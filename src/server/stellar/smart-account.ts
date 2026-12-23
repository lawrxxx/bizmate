import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { Address, Operation, StrKey, hash, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import { KNOWN_AUTH_DIGEST_SCHEMES, computeEntryAuthDigest, createWebAuthnSigner, signerToScVal } from "smart-account-kit";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import type { Passkey } from "@/lib/types";
import { compactSignature, fromB64, point } from "../passkeys/webauthn";
import { passkeyEnv, stellarEnv } from "../env";
import { NETWORK_PASSPHRASE, assertTestnet, rpcServer, sponsor, usdcContract } from "./config";
import { chainJobId, viewContract } from "./escrow";

/**
 * Customers' own accounts: OpenZeppelin smart accounts, handled through
 * Stellar's Smart Account Kit. The only signers are the customer's passkeys, so
 * nothing in here can spend from one. It prepares what the customer will sign,
 * and wraps their signature the way the account expects it.
 */
export const ACCOUNT_WASM = "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1"; // stellar-accounts v0.8.0
const SCHEME = KNOWN_AUTH_DIGEST_SCHEMES[ACCOUNT_WASM]!;
/** Every account has one rule: any of its passkeys, guarded by the recovery policy. */
const RULE = 0;
const SIGNATURE_LEDGERS = 720; // about an hour

export const isSmart = (address: string) => address.startsWith("C");
type Key = Pick<Passkey, "credential_id" | "public_key">;

const address = (a: string) => Address.fromString(a).toScVal();
const u32 = (n: number) => xdr.ScVal.scvU32(n);
export const signerVal = (k: Key) => signerToScVal(createWebAuthnSigner(
  passkeyEnv.read().WEBAUTHN_VERIFIER_ID, Buffer.from(point(k.public_key)), k.credential_id,
));

const salt = (credentialId: string) => createHash("sha256").update(fromB64(credentialId)).digest();

/** Where the account for this passkey will live. Only our sponsor account can create it there. */
export function accountAddress(credentialId: string): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({
    networkId: hash(Buffer.from(NETWORK_PASSPHRASE)),
    contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({
      address: Address.fromString(sponsor().publicKey()).toScAddress(), salt: salt(credentialId),
    })),
  }));
  return StrKey.encodeContract(hash(preimage.toXdr()));
}

export function createAccountOp(k: Key): xdr.Operation {
  return Operation.createCustomContract({
    address: Address.fromString(sponsor().publicKey()), wasmHash: Buffer.from(ACCOUNT_WASM, "hex"), salt: salt(k.credential_id),
    constructorArgs: [
      xdr.ScVal.scvVec([signerVal(k)]),
      xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: address(passkeyEnv.read().RECOVERY_CONTRACT_ID), val: xdr.ScVal.scvVoid() })]),
    ],
  });
}

// What can be signed -------------------------------------------------------------

export interface Call { contract: string; fn: string; args: xdr.ScVal[]; inner?: Call[] }

const job = (id: string) => xdr.ScVal.scvBytes(chainJobId(id));
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
const escrowId = () => stellarEnv.read().ESCROW_CONTRACT_ID;

/** Paying names the job, the exact amount and where it goes. The signature is worthless for anything else. */
export const fundCall = (customer: string, jobId: string, amount: bigint): Call => ({
  contract: escrowId(), fn: "fund", args: [job(jobId), i128(amount)],
  inner: [{ contract: usdcContract(), fn: "transfer", args: [address(customer), address(escrowId()), i128(amount)] }],
});
export const acceptCall = (jobId: string): Call => ({ contract: escrowId(), fn: "accept", args: [job(jobId)] });
export const disputeCall = (customer: string, jobId: string): Call => ({ contract: escrowId(), fn: "dispute", args: [job(jobId), address(customer)] });
export const addPasskeyCall = (account: string, k: Key): Call => ({ contract: account, fn: "add_signer", args: [u32(RULE), signerVal(k)] });
/** The number the account gave this passkey. */
export const signerId = async (account: string, k: Key) => Number(await viewContract(account, "get_signer_id", signerVal(k)));
export function removePasskeyCall(account: string, id: number): Call {
  return { contract: account, fn: "remove_signer", args: [u32(RULE), u32(id)] };
}

const invocation = (c: Call) => new xdr.InvokeContractArgs({
  contractAddress: Address.fromString(c.contract).toScAddress(), functionName: c.fn, args: c.args,
});
const tree = (c: Call): xdr.SorobanAuthorizedInvocation => new xdr.SorobanAuthorizedInvocation({
  function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(invocation(c)), subInvocations: (c.inner ?? []).map(tree),
});
const count = (c: Call): number => 1 + (c.inner ?? []).reduce((n, i) => n + count(i), 0);
const countTree = (t: xdr.SorobanAuthorizedInvocation): number => 1 + t.subInvocations.reduce((n, i) => n + countTree(i), 0);

function withSignature(e: xdr.SorobanAuthorizationEntry, signature: xdr.ScVal) {
  if (e.credentials.type !== "sorobanCredentialsAddress") throw new Error("Unexpected kind of approval");
  const c = e.credentials.address;
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({
      address: c.address, nonce: c.nonce, signatureExpirationLedger: c.signatureExpirationLedger, signature,
    })),
    rootInvocation: e.rootInvocation,
  });
}

/** An approval waiting for a signature. The nonce makes it good for one use on the network. */
async function unsigned(account: string, call: Call) {
  await assertTestnet();
  const { sequence } = await rpcServer().getLatestLedger();
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({
      address: Address.fromString(account).toScAddress(), nonce: randomBytes(8).readBigInt64BE(),
      signatureExpirationLedger: sequence + SIGNATURE_LEDGERS, signature: xdr.ScVal.scvVoid(),
    })),
    rootInvocation: tree(call),
  });
}

/** What to hand to the passkey: a fingerprint of this exact call by this exact account. */
export async function prepare(account: string, call: Call): Promise<{ entry: string; digest: Uint8Array }> {
  const e = await unsigned(account, call);
  const rules = Array<number>(count(call)).fill(RULE);
  const credentials = e.credentials.type === "sorobanCredentialsAddress" ? e.credentials.address : null;
  const { authDigest } = computeEntryAuthDigest(NETWORK_PASSPHRASE, e, credentials!.signatureExpirationLedger, rules, SCHEME);
  return { entry: e.toXdr("base64"), digest: new Uint8Array(authDigest) };
}

const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const map = (o: [string, xdr.ScVal][]) => xdr.ScVal.scvMap(o.map(([k, val]) => new xdr.ScMapEntry({ key: sym(k), val })));
const payload = (rules: number, signers: xdr.ScMapEntry[]) => map([
  ["context_rule_ids", xdr.ScVal.scvVec(Array.from({ length: rules }, () => u32(RULE)))], ["signers", xdr.ScVal.scvMap(signers)],
]);

/** Puts the customer's passkey signature into the approval. The network checks it again, on its own. */
export function attach(entry: string, k: Key, a: AuthenticationResponseJSON): string {
  const e = xdr.SorobanAuthorizationEntry.fromXdr(entry, "base64");
  const proof = map([
    ["authenticator_data", xdr.ScVal.scvBytes(fromB64(a.response.authenticatorData))],
    ["client_data", xdr.ScVal.scvBytes(fromB64(a.response.clientDataJSON))],
    ["signature", xdr.ScVal.scvBytes(compactSignature(fromB64(a.response.signature)))],
  ]);
  const signers = [new xdr.ScMapEntry({ key: signerVal(k), val: xdr.ScVal.scvBytes(proof.toXdr()) })];
  return withSignature(e, payload(countTree(e.rootInvocation), signers)).toXdr("base64");
}

/** For finishing a recovery: carries no signature, and only the recovery contract can let it through. */
export async function unsignedApproval(account: string, call: Call): Promise<string> {
  return withSignature(await unsigned(account, call), payload(count(call), [])).toXdr("base64");
}

export function callOp(call: Call, auth: string): xdr.Operation {
  return Operation.invokeHostFunction({
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(invocation(call)), auth: [xdr.SorobanAuthorizationEntry.fromXdr(auth, "base64")],
  });
}

// Reading back -------------------------------------------------------------------

/** Confirms on the network that this passkey controls the account and the recovery policy guards it. */
export async function controls(account: string, k: Key): Promise<boolean> {
  const rule = (await viewContract(account, "get_context_rule", u32(RULE))) as { signers: unknown[]; policies: string[] };
  const want = JSON.stringify(plain(scValToNative(signerVal(k))));
  return rule.signers.some((s) => JSON.stringify(plain(s)) === want)
    && rule.policies.length === 1 && rule.policies[0] === passkeyEnv.read().RECOVERY_CONTRACT_ID;
}
const plain = (v: unknown): unknown => v instanceof Uint8Array ? Buffer.from(v).toString("hex") : Array.isArray(v) ? v.map(plain) : v;

let delay: number | undefined;
/** How long a recovery has to wait. Fixed in the contract. */
export async function recoverySeconds(): Promise<number> {
  return (delay ??= Number(await viewContract(passkeyEnv.read().RECOVERY_CONTRACT_ID, "delay")));
}
