import { randomUUID } from "node:crypto";
import { Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { beforeAll, describe, expect, it } from "vitest";
import type { ChainTx, Job, Task } from "@/lib/types";
import { must, serviceDb } from "@/server/db";
import { stellarEnv } from "@/server/env";
import { acceptWork, ledgerFor, payForJob, reportProblem, retryFailedSteps } from "@/server/jobs";
import { reconcileSpending } from "@/server/finance/spending";
import { NETWORK_PASSPHRASE, arbiter, operator, rpcServer, spender, usdc } from "@/server/stellar/config";
import { driveNext, getTxByKey, queueTx, settle } from "@/server/stellar/driver";
import { buildAndSign, readJob } from "@/server/stellar/escrow";
import { activate, usdcBalance } from "@/server/stellar/wallets";
import { type Customer, acceptedJob, fundWallet, getJob, newAddress, newCustomer } from "../support/fixtures";

process.env.LLM_PROVIDER ||= "openai-compatible";
const db = () => serviceDb();
const PRICE = 30_000_000n;
let c: Customer, wallet: string;
beforeAll(async () => { c = await newCustomer("money"); wallet = (await fundWallet(c)).address; });

const deliver = async (job: Job) => {
  await queueTx({ key: `job:${job.id}:deliver`, kind: "deliver", source: operator().publicKey(), jobId: job.id, businessId: job.business_id });
  await settle(`job:${job.id}:deliver`, "test");
  return getJob(job.id);
};
const paid = async () => { const j = await acceptedJob(c); await payForJob(j, c.userId); return getJob(j.id); };
const vendor = async () => ((await must(db().from("vendors").insert({
  name: "Test", capability: "page_check", url: `http://localhost/${randomUUID()}`, pay_to: newAddress(), max_price: 10_000_000, agents: ["research_analyst"], active: false,
}).select().single())) as { id: string; pay_to: string });
/** A service with a real account that can receive test USDC. */
const vendorThatCanBePaid = async () => {
  const kp = Keypair.random();
  await activate(kp);
  return (await must(db().from("vendors").insert({
    name: "Test", capability: "page_check", url: `http://localhost/${randomUUID()}`, pay_to: kp.publicKey(), max_price: 10_000_000, agents: ["research_analyst"], active: false,
  }).select().single())) as { id: string; pay_to: string };
};
/** Pays straight from the spending account, the way a crash would leave it: on the network, unknown to the app. */
async function payFromSpender(to: string, amount: string): Promise<string> {
  const tx = new TransactionBuilder(await rpcServer().getAccount(spender().publicKey()), { fee: "10000", networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(Operation.payment({ destination: to, asset: usdc(), amount })).setTimeout(60).build();
  tx.sign(spender());
  const sent = await rpcServer().sendTransaction(tx);
  expect((await rpcServer().pollTransaction(sent.hash, { attempts: 30 })).status).toBe("SUCCESS");
  return sent.hash;
}
const ask = async (job: Job, amount: bigint, to?: { id: string; pay_to: string }) => {
  const v = to ?? await vendor();
  const task = ((await must(db().from("tasks").select("*").eq("job_id", job.id).eq("kind", "work"))) as Task[])[0]!;
  return ((await must(db().from("spend_requests").insert({
    idempotency_key: randomUUID(), job_id: job.id, task_id: task.id, agent: task.agent, vendor_id: v.id, pay_to: v.pay_to, amount: amount.toString(), purpose: "test",
  }).select().single())) as { id: string }).id;
};
const approve = (id: string) => must(db().rpc("approve_spend", { p_request: id, p_by: "test", p_reason: "test", p_source: operator().publicKey(), p_to: spender().publicKey() }));

describe("one job from payment to settlement", () => {
  it("takes the money once however many times pay is pressed, and settles once", async () => {
    const job = await acceptedJob(c), before = await usdcBalance(wallet);
    await Promise.all([1, 2, 3].map(() => payForJob(job, c.userId)));
    expect(await usdcBalance(wallet)).toBe(before - PRICE);
    expect(await getJob(job.id)).toMatchObject({ status: "in_progress" });
    expect(await readJob(job.id)).toMatchObject({ status: "Funded", amount: PRICE, spent: 0n, customer: wallet });
    const ready = (await must(db().from("tasks").select("agent").eq("job_id", job.id).eq("status", "ready"))) as Task[];
    expect(ready.map((t) => t.agent)).toEqual(["research_analyst"]);

    const review = await deliver(job);
    expect(review.status).toBe("review");
    await Promise.all([1, 2].map(() => acceptWork(review, c.userId)));
    expect(await getJob(job.id)).toMatchObject({ status: "completed" });
    expect(await readJob(job.id)).toMatchObject({ status: "Settled" });
    expect(await ledgerFor({ jobId: job.id })).toMatchObject({ customer: -PRICE, escrow: 0n, treasury: PRICE });
  });
  it("refuses payment when the balance is too low, and charges nothing", async () => {
    const poor = await newCustomer("poor");
    const job = await acceptedJob(poor);
    await expect(payForJob(job, poor.userId)).rejects.toThrow(/Add test USDC/);
    expect(await getTxByKey(`job:${job.id}:fund`)).toBeNull();
  });
});

describe("budget", () => {
  it("two requests at the same moment cannot both use the last of the budget", async () => {
    const job = await paid(); // limits: 0.30 in total, 0.15 each
    const ids = await Promise.all([1, 2, 3].map(() => ask(job, 1_500_000n)));
    const results = await Promise.all(ids.map(approve));
    expect([...results].sort()).toEqual(["approved", "approved", "over_budget"]);
    for (const id of ids) await getTxByKey(`spend:${id}:release`).then((t) => t && settle(t.idempotency_key, "test"));
    expect(await readJob(job.id)).toMatchObject({ spent: 3_000_000n });
    expect((await ledgerFor({ jobId: job.id })).escrow).toBe(PRICE - 3_000_000n);
    // Money still out with a service blocks closing the job.
    await expect(acceptWork(await deliver(job), c.userId)).rejects.toThrow(/small payment/);
  });
  it("a payment that can't be checked is left for a person, and doesn't hold up the others", async () => {
    const [odd, fine] = [await paid(), await paid()];
    const [a, b] = [await ask(odd, 1_000_000n), await ask(fine, 1_000_000n)];
    for (const id of [a, b]) { await approve(id); await settle(`spend:${id}:release`, "test"); }
    // As if the network had forgotten that far back.
    await must(db().from("chain_transactions").update({ ledger: 999_999_999 }).eq("idempotency_key", `spend:${a}:release`).select("id"));
    await reconcileSpending(-1000);
    const status = async (id: string) => ((await must(db().from("spend_requests").select("status").eq("id", id).single())) as { status: string }).status;
    expect(await status(a)).toBe("released");
    expect((await getJob(odd.id)).needs_help).toBe(true);
    expect(await status(b)).toBe("returning");
    expect((await settle(`spend:${b}:return`, "test")).status).toBe("confirmed");
    expect(await status(b)).toBe("returned");
  });
  it("one payment found on the network is booked once, and the other request's money comes back", async () => {
    // Two requests for the same amount to the same service. Only one was really paid before a crash.
    const job = await paid(), v = await vendorThatCanBePaid();
    const ids = [await ask(job, 1_000_000n, v), await ask(job, 1_000_000n, v)];
    for (const id of ids) { await approve(id); await settle(`spend:${id}:release`, "test"); }
    const hash = await payFromSpender(v.pay_to, "0.1000000");
    await reconcileSpending(-1000);
    for (const id of ids) if (await getTxByKey(`spend:${id}:return`)) await settle(`spend:${id}:return`, "test");
    const rows = (await must(db().from("spend_requests").select("status").in("id", ids))) as { status: string }[];
    expect(rows.map((r) => r.status).sort()).toEqual(["paid", "returned"]);
    const booked = (await must(db().from("chain_transactions").select("status").eq("tx_hash", hash))) as { status: string }[];
    expect(booked).toEqual([{ status: "confirmed" }]);
    expect((await ledgerFor({ jobId: job.id }))).toMatchObject({ escrow: PRICE - 1_000_000n, agent_spending: 0n, vendor: 1_000_000n });
    expect(await readJob(job.id)).toMatchObject({ spent: 1_000_000n });
  });
  it("the contract refuses an over-limit payment even if our own checks are skipped", async () => {
    const job = await paid(), id = await ask(job, 1n);
    const key = `test:bypass:${id}`;
    await queueTx({ key, kind: "spend", source: operator().publicKey(), jobId: job.id, businessId: job.business_id, spendRequestId: id, amount: 1_500_001n, params: { to: spender().publicKey() } });
    expect(await settle(key, "test")).toMatchObject({ status: "failed", error: "OverPaymentLimit" });
    const id2 = await ask(job, 1n), key2 = `test:bypass:${id2}`;
    await queueTx({ key: key2, kind: "spend", source: operator().publicKey(), jobId: job.id, businessId: job.business_id, spendRequestId: id2, amount: 1n, params: { to: newAddress() } });
    expect(await settle(key2, "test")).toMatchObject({ status: "failed", error: "PayeeNotAllowed" });
    expect((await ledgerFor({ jobId: job.id })).escrow).toBe(PRICE);
  });
});

describe("disputes and refunds", () => {
  it("splits the held money exactly as decided", async () => {
    const job = await deliver(await paid()), before = await usdcBalance(wallet);
    await reportProblem(job, c.userId, "This is not what I asked for");
    expect(await getJob(job.id)).toMatchObject({ status: "disputed" });
    await expect(acceptWork(await getJob(job.id), c.userId)).rejects.toThrow();
    const decide = (n: bigint) => must(db().rpc("decide_dispute", { p_job: job.id, p_staff: c.userId, p_refund: n.toString(), p_note: "Split between both", p_source: arbiter().publicKey() }));
    expect(await decide(PRICE + 1n)).toBe("bad_amount");
    expect(await decide(10_000_000n)).toBe("ok");
    expect(await decide(PRICE)).toBe("already_decided");
    await settle(`job:${job.id}:resolve`, "test");
    expect(await usdcBalance(wallet)).toBe(before + 10_000_000n);
    expect(await ledgerFor({ jobId: job.id })).toMatchObject({ escrow: 0n, treasury: 20_000_000n, customer: -20_000_000n });
  });
  it("refunds in full, once", async () => {
    const job = await paid(), before = await usdcBalance(wallet);
    const refund = () => must(db().rpc("queue_refund", { p_job: job.id, p_actor: "test", p_source: operator().publicKey() }));
    expect(await refund()).toBe("ok");
    expect(await refund()).toBe("closed");
    await settle(`job:${job.id}:refund`, "test");
    expect(await usdcBalance(wallet)).toBe(before + PRICE);
    expect(await getJob(job.id)).toMatchObject({ status: "refunded" });
  });
});

describe("when things break half way", () => {
  const sign = async (key: string, patch: Partial<ChainTx> = {}) => {
    const row = (await getTxByKey(key))!;
    const s = await buildAndSign(row);
    await must(db().from("chain_transactions").update({ status: "submitted", tx_hash: s.hash, signed_xdr: s.xdr, expires_at: s.expiresAt.toISOString(), ...patch }).eq("id", row.id).select());
    return s;
  };
  const queueRefund = async () => {
    const job = await paid();
    await must(db().rpc("queue_refund", { p_job: job.id, p_actor: "test", p_source: operator().publicKey() }));
    return job;
  };
  it("a crash after signing re-sends the very same transaction", async () => {
    const job = await queueRefund(), key = `job:${job.id}:refund`;
    const s = await sign(key);
    expect(await settle(key, "after-crash")).toMatchObject({ status: "confirmed", tx_hash: s.hash });
  });
  it("a crash after sending finds the transaction instead of paying again", async () => {
    const job = await queueRefund(), key = `job:${job.id}:refund`;
    const s = await sign(key), before = await usdcBalance(wallet);
    await rpcServer().sendTransaction(TransactionBuilder.fromXDR(s.xdr, NETWORK_PASSPHRASE));
    await rpcServer().pollTransaction(s.hash, { attempts: 20 });
    expect(await settle(key, "after-crash")).toMatchObject({ status: "confirmed", tx_hash: s.hash });
    expect(await usdcBalance(wallet)).toBe(before + PRICE);
  });
  it("an expired transaction that never landed is replaced", async () => {
    const job = await queueRefund(), key = `job:${job.id}:refund`;
    await sign(key, { expires_at: new Date(Date.now() - 120_000).toISOString() });
    await driveNext("w", (await getTxByKey(key))!.id);
    expect(await getTxByKey(key)).toMatchObject({ status: "queued", tx_hash: null });
    expect(await settle(key, "w")).toMatchObject({ status: "confirmed" });
  });
  it("a task whose worker vanished is picked up again, and the late worker is ignored", async () => {
    const job = await paid();
    const claim = async (w: string, s = 60) => ((await must(db().rpc("claim_task", { p_worker: w, p_lease_seconds: s, p_job: job.id }))) as Task[])[0];
    const first = await claim("w1", 0);
    const second = await claim("w2");
    expect(second!.id).toBe(first!.id);
    expect(await claim("w3")).toBeUndefined();
    expect(await db().rpc("complete_task", { p_task: first!.id, p_worker: "w1", p_output: {} }).then((r) => r.data)).toBe(false);
    expect(await db().rpc("complete_task", { p_task: first!.id, p_worker: "w2", p_output: {} }).then((r) => r.data)).toBe(true);
    expect((await claim("w4"))!.kind).toBe("handover");
  });
});

describe("a step that keeps failing", () => {
  it("can be tried again by the customer, without redoing finished work or touching the payment", async () => {
    const job = await paid();
    const step = async () => ((await must(db().from("tasks").select("id,status,attempts").eq("job_id", job.id).eq("agent", "research_analyst").single())) as Task);
    const { id } = await step();
    await must(db().from("tasks").update({ status: "running", attempts: 4, worker: "w" }).eq("id", id).select("id"));
    expect(await must(db().rpc("fail_task", { p_task: id, p_worker: "w", p_error: "model did not answer", p_retry: true }))).toBe(true);
    expect((await getJob(job.id)).needs_help).toBe(true);
    await retryFailedSteps(await getJob(job.id), c.userId);
    expect(await step()).toMatchObject({ status: "ready", attempts: 0 });
    expect((await getJob(job.id)).needs_help).toBe(false);
    expect(await readJob(job.id)).toMatchObject({ status: "Funded", amount: PRICE, spent: 0n });
    await expect(retryFailedSteps(await deliver(job), c.userId)).rejects.toThrow(/moved on/);
  });
});

describe("the ledger", () => {
  it("cannot be edited, deleted or left unbalanced, even by the backend", async () => {
    const row = ((await must(db().from("ledger_entries").select("*").limit(1))) as { id: number; tx_id: string }[])[0]!;
    expect((await db().from("ledger_entries").update({ amount: 1 }).eq("id", row.id)).error).toBeTruthy();
    expect((await db().from("ledger_entries").delete().eq("id", row.id)).error).toBeTruthy();
    expect((await db().from("audit_logs").delete().gt("id", 0)).error).toBeTruthy();
    expect((await db().from("ledger_entries").insert({ tx_id: row.tx_id, account: "vendor", amount: 5, tx_hash: "x" })).error?.message).toMatch(/balance/);
  });
  it("matches what the escrow contract actually holds", async () => {
    const id = stellarEnv.read().ESCROW_CONTRACT_ID;
    // Other test files are moving money too, so give payments in flight a moment to be booked.
    await expect.poll(async () => (await usdcBalance(id)) - ((await ledgerFor({})).escrow ?? 0n), { timeout: 45_000, interval: 300 }).toBe(0n);
  });
});
