/**
 * Sets up everything BizMate needs on Stellar testnet: accounts, USDC
 * trustlines, the escrow contract and its payee allow-list. Prints the lines
 * for your .env.local. Nothing is written to disk.
 *
 *   npm run setup:stellar               everything, for a new deployment
 *   npm run setup:stellar -- passkeys   only what passkey accounts need, for one that already runs
 */
import { randomBytes } from "node:crypto";
import { Address, Contract, Keypair, Networks, Operation, nativeToScVal } from "@stellar/stellar-sdk";
import { artifact, assertTestnet, deploy, open, send, server, upload, usdc } from "./chain";

const env = process.env;
const keyFor = (name: string) => (env[name] ? Keypair.fromSecret(env[name]!) : Keypair.random());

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
  await assertTestnet();
  await passkeys();
  if (process.argv[2] === "passkeys") return;
  const names = ["ADMIN", "OPERATOR", "ARBITER", "TREASURY", "SPENDER", "TEST_FLOAT", "X402_SELLER", "X402_FACILITATOR"] as const;
  const k = Object.fromEntries(names.map((n) => [n, keyFor(`${n}_SECRET_KEY`)])) as Record<(typeof names)[number], Keypair>;
  console.error("Opening accounts...");
  await Promise.all(names.map((n) => open(k[n])));
  console.error("Letting them hold USDC...");
  await Promise.all((["TREASURY", "SPENDER", "TEST_FLOAT", "X402_SELLER"] as const).map((n) => send(k[n], Operation.changeTrust({ asset: usdc }), false)));

  console.error("Uploading the escrow contract...");
  const roles = (["ADMIN", "OPERATOR", "ARBITER", "TREASURY"] as const).map((n) => new Address(k[n].publicKey()).toScVal());
  const id = await deploy(k.ADMIN, await upload(k.ADMIN, artifact("bizmate_escrow.wasm")), [...roles, new Address(usdc.contractId(Networks.TESTNET)).toScVal()]);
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
