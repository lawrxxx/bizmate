/**
 * The money side of BizMate in one command, on public Stellar testnet.
 * Needs no keys, no .env and no database:
 *
 *   npm run demo
 *
 * It opens fresh accounts, deploys this repository's escrow contract, and takes
 * two jobs through it: one the customer accepts and one that is refunded. In
 * between it signs as the app's own backend and tries to break the spending
 * rules. The run fails if the contract lets any of that through.
 *
 * The AI agents, passkeys and x402 are not part of this. They need the full app.
 *
 * With `-- --leave-open` it stops after the spending and prints the settings for
 * the live check on /demo (src/lib/guard-job.ts). Set TEST_FLOAT_SECRET_KEY to
 * use Circle's testnet USDC. Otherwise the run issues its own test asset.
 */
import { randomBytes } from "node:crypto";
import { Address, Asset, BASE_FEE, Contract, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { formatMoney, parseUsdc, toDecimalString } from "../src/lib/money";
import { escrowError } from "../src/lib/escrow-errors";
import { PAYMENT_LIMIT_BPS, SPEND_LIMIT_BPS } from "../src/lib/services";
import { explorerAddress, explorerTx } from "../src/lib/testnet";
import { artifact, assertTestnet, deploy, open, send, server, upload, usdc as circle } from "./chain";

const leaveOpen = process.argv.includes("--leave-open");
const float = process.env.TEST_FLOAT_SECRET_KEY ? Keypair.fromSecret(process.env.TEST_FLOAT_SECRET_KEY) : null;
const PRICE = parseUsdc("15"), SPEND = (PRICE * SPEND_LIMIT_BPS) / 10_000n, EACH = (PRICE * PAYMENT_LIMIT_BPS) / 10_000n;

const addr = (a: string) => new Address(a).toScVal();
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
const u64 = (n: number) => nativeToScVal(BigInt(n), { type: "u64" });
const bytes = (b: Buffer) => xdr.ScVal.scvBytes(b);

async function main() {
  await assertTestnet();
  const [admin, operator, arbiter, treasury, spender, customer, issuer, stranger] = Array.from({ length: 8 }, () => Keypair.random()) as
    [Keypair, Keypair, Keypair, Keypair, Keypair, Keypair, Keypair, Keypair];
  const asset = float ? circle : new Asset("USDC", issuer.publicKey());
  console.log("Stellar testnet. Every account below is new and its key is thrown away at the end.");
  console.log(float ? "Using Circle's testnet USDC.\n" : "Using a stand-in test asset called USDC, issued by this run. It is worth nothing.\n");
  await Promise.all([admin, operator, treasury, spender, customer, issuer].map(open));
  await Promise.all([treasury, spender, customer].map((k) => send(k, Operation.changeTrust({ asset }), false)));
  if (!float) await send(issuer, Operation.createStellarAssetContract({ asset })); // lets contracts move the stand-in asset
  await send(float ?? issuer, Operation.payment({ destination: customer.publicKey(), asset, amount: toDecimalString(PRICE) }), false);

  const id = await deploy(admin, await upload(admin, artifact("bizmate_escrow.wasm")),
    [...[admin, operator, arbiter, treasury].map((k) => addr(k.publicKey())), addr(asset.contractId(Networks.TESTNET))]);
  await send(admin, new Contract(id).call("set_payee", addr(spender.publicKey()), nativeToScVal(true)));
  console.log(`Escrow contract  ${explorerAddress(id)}\n`);

  const step = async (what: string, who: Keypair, method: string, ...args: xdr.ScVal[]) => {
    const r = await send(who, new Contract(id).call(method, ...args));
    console.log(`  done     ${what}\n           ${explorerTx(r.txHash)}`);
  };
  /** Asks the network what would happen, without sending. It must be refused for the reason we expect. */
  const refused = async (what: string, reason: string, who: Keypair, method: string, ...args: xdr.ScVal[]) => {
    const tx = new TransactionBuilder(await server.getAccount(who.publicKey()), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(new Contract(id).call(method, ...args)).setTimeout(30).build();
    const sim = await server.simulateTransaction(tx);
    const got = rpc.Api.isSimulationError(sim) ? escrowError(sim.error) ?? sim.error : "allowed";
    if (got !== reason) throw new Error(`${what}: expected ${reason}, got ${got}`);
    console.log(`  refused  ${what} (${reason})`);
  };
  const held = async (job: Buffer) => {
    const tx = new TransactionBuilder(await server.getAccount(operator.publicKey()), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(new Contract(id).call("get_job", bytes(job))).setTimeout(30).build();
    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    const j = scValToNative(sim.result!.retval) as { amount: bigint; spent: bigint };
    return j.amount - j.spent;
  };
  const create = (job: Buffer, amount: bigint, limit: bigint, each: bigint) => step(`Job registered: ${formatMoney(amount)}, agents may spend ${formatMoney(limit)}`, operator, "create_job",
    bytes(job), addr(customer.publicKey()), i128(amount), i128(limit), i128(each), u64(Math.floor(Date.now() / 1000) + 14 * 86_400), u64(7 * 86_400));
  const pay = (job: Buffer, payment: Buffer, to: Keypair, amount: bigint) => [bytes(job), bytes(payment), addr(to.publicKey()), i128(amount)] as const;

  const job = randomBytes(32), first = randomBytes(32);
  // Left open, the job gives nothing back, so it takes the whole balance. Otherwise keep some for the second job.
  const second = parseUsdc("3"), price = leaveOpen ? PRICE : PRICE - second;
  const limit = leaveOpen ? SPEND : (price * SPEND_LIMIT_BPS) / 10_000n, each = leaveOpen ? EACH : (price * PAYMENT_LIMIT_BPS) / 10_000n;
  console.log("Job 1: funded, spent from, accepted");
  await create(job, price, limit, each);
  await refused("Agents spend before the customer has paid", "WrongStatus", operator, "spend", ...pay(job, first, spender, 1n));
  await step(`Customer funds the escrow with ${formatMoney(price)}`, customer, "fund", bytes(job), i128(price));
  await step(`Backend releases ${formatMoney(each)} for an agent purchase`, operator, "spend", ...pay(job, first, spender, each));
  const next = (each * 2n) / 3n;
  await step(`Backend releases ${formatMoney(next)} for another`, operator, "spend", ...pay(job, randomBytes(32), spender, next));

  console.log("\nNow the backend's own key tries to break the rules");
  await refused("Pay the same request twice", "PaymentExists", operator, "spend", ...pay(job, first, spender, 1n));
  await refused("Pay an address that isn't on the list", "PayeeNotAllowed", operator, "spend", ...pay(job, randomBytes(32), stranger, 1n));
  await refused("Pay more than one payment may be", "OverPaymentLimit", operator, "spend", ...pay(job, randomBytes(32), spender, each + 1n));
  await refused("Pay more than is left of the job's budget", "OverSpendLimit", operator, "spend", ...pay(job, randomBytes(32), spender, next));
  await refused("Release the payment before the work is delivered", "WrongStatus", customer, "accept", bytes(job));

  if (leaveOpen) {
    console.log(`\nLeft open, holding ${formatMoney(await held(job))}. For src/lib/guard-job.ts:\n${JSON.stringify({
      contract: id, job: job.toString("hex"), paid: first.toString("hex"), operator: operator.publicKey(), payee: spender.publicKey(), stranger: stranger.publicKey(),
    }, null, 2)}`);
    return;
  }
  console.log("");
  await step("Backend marks the work delivered, which closes the budget", operator, "deliver", bytes(job));
  await refused("Agents spend after delivery", "WrongStatus", operator, "spend", ...pay(job, randomBytes(32), spender, 1n));
  await step(`Customer accepts, and the remaining ${formatMoney(await held(job))} is released`, customer, "accept", bytes(job));

  const other = randomBytes(32);
  console.log("\nJob 2: refunded");
  await create(other, second, 0n, 0n);
  await step(`Customer funds the escrow with ${formatMoney(second)}`, customer, "fund", bytes(other), i128(second));
  await step("Backend refunds it. The contract only allows this to go to the customer", operator, "refund", bytes(other));
  await refused("Refund it again", "WrongStatus", operator, "refund", bytes(other));
  console.log("\nAll done. The contract behaved as the README says.");
}
main().catch((e: unknown) => { console.error(`\nStopped: ${(e as Error).message}`); process.exit(1); });
