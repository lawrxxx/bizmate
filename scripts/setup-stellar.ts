/**
 * Sets up everything BizMate needs on Stellar testnet: accounts, USDC
 * trustlines, the escrow contract and its payee allow-list. Prints the lines
 * for your .env.local. Nothing is written to disk.
 *
 *   npm run setup:stellar               everything, for a new deployment
 *   npm run setup:stellar -- passkeys   only what passkey accounts need, for one that already runs
 */
import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { isTestIssuer, isTestnetUrl } from "../src/lib/testnet";
import {
  Address, Asset, BASE_FEE, Contract, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative, type xdr,
} from "@stellar/stellar-sdk";

const env = process.env;
const RPC = env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
const FRIENDBOT = env.STELLAR_FRIENDBOT_URL || "https://friendbot.stellar.org";
const ISSUER = env.USDC_ISSUER || "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const usdc = new Asset("USDC", ISSUER);
const server = new rpc.Server(RPC, { allowHttp: RPC.startsWith("http://localhost") });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function open(kp: Keypair) {
  if (await server.getAccount(kp.publicKey()).then(() => true, () => false)) return;
  const r = await fetch(`${FRIENDBOT}?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`Friendbot answered ${r.status}: ${await r.text()}`);
  for (let i = 0; i < 20; i++) {
    if (await server.getAccount(kp.publicKey()).then(() => true, () => false)) return;
    await wait(1000);
  }
  throw new Error("The account did not appear");
}

async function send(kp: Keypair, op: xdr.Operation, soroban = true) {
  let tx = new TransactionBuilder(await server.getAccount(kp.publicKey()), { fee: String(Number(BASE_FEE) * 100), networkPassphrase: Networks.TESTNET })
    .addOperation(op).setTimeout(120).build();
  if (soroban) tx = await server.prepareTransaction(tx);
  tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`Refused: ${JSON.stringify(sent.errorResult)}`);
  const r = await server.pollTransaction(sent.hash, { attempts: 60 });
  if (r.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`Transaction ${sent.hash} ended as ${r.status}`);
  return r;
}

const artifact = (name: string) => readFileSync(new URL(`../contracts/artifacts/${name}`, import.meta.url));
const keyFor = (name: string) => (env[name] ? Keypair.fromSecret(env[name]!) : Keypair.random());

/** Uploads contract code unless the network already has it. */
async function upload(kp: Keypair, wasm: Buffer): Promise<Buffer> {
  const hash = createHash("sha256").update(wasm).digest();
  if (!(await server.getContractWasmByHash(hash).then(() => true, () => false))) await send(kp, Operation.uploadContractWasm({ wasm }));
  return hash;
}
async function deploy(kp: Keypair, wasmHash: Buffer, constructorArgs: xdr.ScVal[] = []) {
  const made = await send(kp, Operation.createCustomContract({ address: new Address(kp.publicKey()), wasmHash, salt: randomBytes(32), constructorArgs }));
  return scValToNative(made.returnValue!) as string;
}

/** Passkey accounts: who pays to open them, who may start a recovery, and the contract that makes recoveries wait. */
async function passkeys() {
  const sponsor = keyFor("SPONSOR_SECRET_KEY"), recovery = keyFor("RECOVERY_SECRET_KEY");
  console.error("Opening the sponsor and recovery accounts...");
  await Promise.all([open(sponsor), open(recovery)]);
  console.error("Checking the OpenZeppelin account code...");
  await upload(sponsor, artifact("openzeppelin/smart_account.wasm"));
  let verifier = env.WEBAUTHN_VERIFIER_ID || "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
  const code = artifact("openzeppelin/webauthn_verifier.wasm");
  const live = await server.getContractWasmByContractId(verifier).catch(() => null);
  if (!live) verifier = await deploy(sponsor, await upload(sponsor, code));
  else if (!Buffer.from(live).equals(code)) throw new Error("The passkey checker on this network is not the version BizMate was tested with");
  console.error("Uploading the recovery contract...");
  const wait = BigInt(env.RECOVERY_DELAY_SECONDS || 172_800);
  const id = await deploy(sponsor, await upload(sponsor, artifact("bizmate_recovery.wasm")), [
    new Address(recovery.publicKey()).toScVal(), nativeToScVal(wait, { type: "u64" }),
  ]);
  console.log(`# --- Passkey sign-in: add to .env.local (and to Vercel) ---
SPONSOR_SECRET_KEY=${sponsor.secret()}
RECOVERY_SECRET_KEY=${recovery.secret()}
RECOVERY_CONTRACT_ID=${id}
WEBAUTHN_VERIFIER_ID=${verifier}
`);
}

async function main() {
  if (![RPC, FRIENDBOT].every(isTestnetUrl) || !isTestIssuer(ISSUER)) throw new Error("This script only runs on Stellar testnet, with a testnet USDC issuer");
  if ((await server.getNetwork()).passphrase !== Networks.TESTNET) throw new Error("This script only runs on testnet");
  await passkeys();
  if (process.argv[2] === "passkeys") return;
  const names = ["ADMIN", "OPERATOR", "ARBITER", "TREASURY", "SPENDER", "TEST_FLOAT", "X402_SELLER", "X402_FACILITATOR"] as const;
  const k = Object.fromEntries(names.map((n) => [n, keyFor(`${n}_SECRET_KEY`)])) as Record<(typeof names)[number], Keypair>;
  console.error("Opening accounts...");
  await Promise.all(names.map((n) => open(k[n])));
  console.error("Letting them hold USDC...");
  await Promise.all((["TREASURY", "SPENDER", "TEST_FLOAT", "X402_SELLER"] as const).map((n) => send(k[n], Operation.changeTrust({ asset: usdc }), false)));

  console.error("Uploading the escrow contract...");
  const wasm = artifact("bizmate_escrow.wasm");
  const up = await send(k.ADMIN, Operation.uploadContractWasm({ wasm }));
  const wasmHash = scValToNative(up.returnValue!) as Uint8Array;
  const roles = (["ADMIN", "OPERATOR", "ARBITER", "TREASURY"] as const).map((n) => new Address(k[n].publicKey()).toScVal());
  const made = await send(k.ADMIN, Operation.createCustomContract({
    address: new Address(k.ADMIN.publicKey()), wasmHash: Buffer.from(wasmHash), salt: randomBytes(32),
    constructorArgs: [...roles, new Address(usdc.contractId(Networks.TESTNET)).toScVal()],
  }));
  const id = scValToNative(made.returnValue!) as string;
  console.error("Allowing the spending account as a payee...");
  await send(k.ADMIN, new Contract(id).call("set_payee", new Address(k.SPENDER.publicKey()).toScVal(), nativeToScVal(true)));

  console.log(`# --- Add to .env.local (and to Vercel) ---
ESCROW_CONTRACT_ID=${id}
OPERATOR_SECRET_KEY=${k.OPERATOR.secret()}
ARBITER_SECRET_KEY=${k.ARBITER.secret()}
SPENDER_SECRET_KEY=${k.SPENDER.secret()}
TEST_FLOAT_SECRET_KEY=${k.TEST_FLOAT.secret()}
WALLET_ENCRYPTION_KEY=${env.WALLET_ENCRYPTION_KEY || randomBytes(32).toString("hex")}
X402_SELLER_ADDRESS=${k.X402_SELLER.publicKey()}
X402_FACILITATOR_SECRET_KEY=${k.X402_FACILITATOR.secret()}

# --- Keep these offline. The app never needs them ---
# ADMIN_SECRET_KEY=${k.ADMIN.secret()}
# TREASURY_SECRET_KEY=${k.TREASURY.secret()}
# X402_SELLER_SECRET_KEY=${k.X402_SELLER.secret()}

# --- Next: put test USDC in the float ---
# Go to https://faucet.circle.com, choose Stellar Testnet, and send to:
# ${k.TEST_FLOAT.publicKey()}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
