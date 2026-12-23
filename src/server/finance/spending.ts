import "server-only";
import type { ChainTx, PolicyCheck, SpendRequest, SpendStatus, Task, Vendor } from "@/lib/types";
import type { JobContext } from "../agents/context";
import { audit, maybe, must, note, serviceDb } from "../db";
import { X402_NETWORK, operator, spender, usdcContract } from "../stellar/config";
import { getTxByKey, queueTx, settle } from "../stellar/driver";
import { findTransfers } from "../stellar/escrow";
import { retry } from "../stellar/wallets";
import { cfoReview } from "./cfo";
import { PageReport } from "./page-check";
import { checkPolicy } from "./policy";
import { type Quote, getQuote, payQuote } from "./x402";

const COMMITTED: SpendStatus[] = ["approved", "released", "paid", "returning"];

export type Purchase = { outcome: string; report?: PageReport };

/** The web developer's request for an outside page check, from asking to paying. */
export async function buyPageCheck(ctx: JobContext, task: Task, html: string, css: string): Promise<Purchase> {
  const db = serviceDb();
  // Once the work has been delivered the budget is closed.
  if (ctx.job.delivered_at) return { outcome: "Skipped, the budget closes at first delivery" };
  const vendor = (await maybe(
    db.from("vendors").select("*").eq("capability", "page_check").eq("active", true).limit(1).maybeSingle(),
  )) as Vendor | null;
  if (!vendor) return { outcome: "No page check service is set up" };
  const body = { html, css };
  let quote: Quote;
  try {
    quote = await getQuote(vendor.url, body);
  } catch (e) {
    return { outcome: `No price: ${(e as Error).message}` };
  }
  try {
    const request = await requestSpend(ctx, task, vendor, quote, "A second check of the finished page before the customer sees it");
    if (request.status !== "released") return { outcome: `Not bought: ${request.cfo_reason ?? request.status}` };
    const { data, txHash } = await payQuote(vendor.url, body, quote);
    await recordServicePayment(request, txHash);
    const report = PageReport.parse(data);
    await note(ctx.job.id, "web_developer", `The page check service scored your website ${report.score} out of 100.`);
    return { outcome: `Paid, scored ${report.score}`, report };
  } catch (e) {
    // Money already released is followed up by reconcileSpending.
    await audit("system", "spend.problem", ctx.job.id, ctx.job.business_id, { task: task.id, error: (e as Error).message });
    return { outcome: `Problem: ${(e as Error).message}` };
  }
}

/** Rules first, then the CFO, then the database budget lock, then the escrow contract. */
export async function requestSpend(ctx: JobContext, task: Task, vendor: Vendor, quote: Quote, purpose: string): Promise<SpendRequest> {
  const db = serviceDb();
  const key = `task:${task.id}:${vendor.id}`;
  const history = (await must(db.from("spend_requests").select("*").eq("job_id", ctx.job.id))) as SpendRequest[];
  const existing = history.find((r) => r.idempotency_key === key);
  // A retried step may not buy the same thing twice.
  if (existing) return existing.status === "released" ? { ...existing, status: "returning", cfo_reason: "Already being bought" } : existing;

  const job = await must(db.from("jobs").select("*").eq("id", ctx.job.id).single()) as JobContext["job"];
  const fresh = (await must(db.from("tasks").select("status,worker").eq("id", task.id).single())) as Task;
  const committed = history.filter((r) => COMMITTED.includes(r.status)).reduce((n, r) => n + BigInt(r.amount), 0n);
  const { allowed, checks } = checkPolicy({
    request: { agent: task.agent, amount: quote.amount, payTo: quote.payTo, network: quote.network, asset: quote.asset },
    vendor: { active: vendor.active, payTo: vendor.pay_to, maxPrice: BigInt(vendor.max_price), agents: vendor.agents },
    job: {
      status: job.status, funded: Boolean(job.funded_at), delivered: Boolean(job.delivered_at),
      spendLimit: BigInt(job.spend_limit), paymentLimit: BigInt(job.payment_limit), committed,
    },
    taskRunning: fresh.status === "running" && fresh.worker === task.worker,
    recentRequests: history.length,
    expected: { network: X402_NETWORK, asset: usdcContract() },
  });
  const inserted = (await must(db.from("spend_requests").insert({
    idempotency_key: key, job_id: job.id, task_id: task.id, agent: task.agent, vendor_id: vendor.id, pay_to: quote.payTo,
    amount: quote.amount.toString(), purpose, checks, status: allowed ? "requested" : "denied",
    ...(allowed ? {} : { decided_by: "rules", cfo_reason: failedRules(checks) }),
  }).select("*").single())) as SpendRequest;
  await audit(task.agent, allowed ? "spend.requested" : "spend.denied", job.id, job.business_id, { request: inserted.id, amount: quote.amount.toString(), checks });
  if (!allowed) return inserted;

  const opinion = await cfoReview({
    jobId: job.id, taskId: task.id, jobTitle: job.title, agent: task.agent, vendor: vendor.name, purpose, amount: quote.amount,
    budget: BigInt(job.spend_limit), committed, checks, earlier: history.map((h) => `${h.purpose} (${h.status})`),
  });
  if (!opinion.approve) {
    await maybe(db.from("spend_requests").update({ status: "needs_review", decided_by: opinion.by, cfo_reason: opinion.reason }).eq("id", inserted.id));
    await audit(opinion.by, "spend.held", job.id, job.business_id, { request: inserted.id, reason: opinion.reason });
    return { ...inserted, status: "needs_review", cfo_reason: opinion.reason };
  }
  const result = await must(db.rpc("approve_spend", {
    p_request: inserted.id, p_by: opinion.by, p_reason: opinion.reason,
    p_source: operator().publicKey(), p_to: spender().publicKey(),
  }));
  if (result === "approved") await settle(`spend:${inserted.id}:release`, task.worker!, 45_000);
  return (await must(db.from("spend_requests").select("*").eq("id", inserted.id).single())) as SpendRequest;
}

const failedRules = (c: PolicyCheck[]) => `Failed: ${c.filter((x) => !x.passed).map((x) => x.rule).join(", ")}`;

/** Books a service payment only after finding that exact transfer on the network. */
async function recordServicePayment(r: SpendRequest, txHash: string) {
  const release = await getTxByKey(`spend:${r.id}:release`);
  const match = await retry(async () => {
    const seen = await findTransfers(spender().publicKey(), r.pay_to, BigInt(r.amount), release!.ledger!);
    return seen.find((t) => t.hash === txHash) ?? Promise.reject(new Error("The payment could not be found on the network yet"));
  }, 8);
  await bookServicePayment(r, match);
}

async function bookServicePayment(r: SpendRequest, t: { hash: string; ledger: number }) {
  const db = serviceDb();
  const job = (await must(db.from("jobs").select("business_id").eq("id", r.job_id).single())) as { business_id: string };
  const tx = await queueTx({
    key: `spend:${r.id}:paid`, kind: "service_payment", source: spender().publicKey(), jobId: r.job_id,
    businessId: job.business_id, spendRequestId: r.id, amount: BigInt(r.amount), params: { to: r.pay_to },
  });
  if (tx.status === "confirmed") return;
  // tx_hash is unique, so one transfer can never be booked for two requests.
  await maybe(db.from("chain_transactions").update({ tx_hash: t.hash }).eq("id", tx.id));
  await must(db.rpc("confirm_chain_tx", { p_id: tx.id, p_ledger: t.ledger }));
}

/**
 * Follows up money that was released but never matched to a payment. If the
 * transfer happened it is booked. If not, once the signed payment can no
 * longer be used, the money goes back to the job.
 */
export async function reconcileSpending(settledForMs = 3 * 60_000): Promise<number> {
  const db = serviceDb();
  const cutoff = new Date(Date.now() - settledForMs).toISOString();
  const open = (await must(
    db.from("spend_requests").select("*").eq("status", "released").lt("updated_at", cutoff).limit(10),
  )) as SpendRequest[];
  for (const r of open) {
    try {
      await reconcileOne(r);
    } catch (e) {
      // Can't tell whether this one was paid, for instance because the network no
      // longer remembers that far back. Leave it exactly as it is for a person,
      // and don't let it hold up everybody else's work.
      console.error(`spend ${r.id} could not be checked:`, e);
      await maybe(db.from("jobs").update({ needs_help: true }).eq("id", r.job_id).eq("needs_help", false));
    }
  }
  return open.length;
}

async function reconcileOne(r: SpendRequest) {
  const db = serviceDb();
  const release = (await getTxByKey(`spend:${r.id}:release`))!;
  const seen = await findTransfers(spender().publicKey(), r.pay_to, BigInt(r.amount), release.ledger!);
  // Ask only about these transfers. Reading every past payment would silently stop at the database's row limit.
  const booked = seen.length
    ? (await must(db.from("chain_transactions").select("tx_hash").in("tx_hash", seen.map((t) => t.hash)))) as Pick<ChainTx, "tx_hash">[] : [];
  const used = new Set(booked.map((x) => x.tx_hash));
  const hit = seen.find((t) => !used.has(t.hash));
  if (hit) return bookServicePayment(r, hit);
  const moved = await must(db.from("spend_requests").update({ status: "returning" }).eq("id", r.id).eq("status", "released").select("id"));
  if (!(moved as unknown[]).length) return;
  await queueTx({
    key: `spend:${r.id}:return`, kind: "return_payment", source: spender().publicKey(), jobId: r.job_id,
    businessId: release.business_id!, spendRequestId: r.id, amount: BigInt(r.amount),
  });
  await audit("system", "spend.returning", r.job_id, release.business_id, { request: r.id });
}
