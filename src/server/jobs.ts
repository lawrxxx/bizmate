import "server-only";
import { randomUUID } from "node:crypto";
import { formatMoney } from "@/lib/money";
import { MAX_REVISIONS, REVIEW_DAYS, WORK_DAYS } from "@/lib/services";
import type { ChainTx, Job } from "@/lib/types";
import { audit, maybe, must, serviceDb } from "./db";
import { canTakeWork } from "./env";
import { operator, testFloat } from "./stellar/config";
import { getTxByKey, queueTx, requeueFailed, settle } from "./stellar/driver";
import { ensureWallet, usdcBalance } from "./stellar/wallets";

/** Shown to the customer as is. */
export class UserError extends Error {}

export async function limit(key: string, max: number, seconds: number) {
  if (!(await must(serviceDb().rpc("hit_rate_limit", { p_key: key, p_max: max, p_window_seconds: seconds })))) {
    throw new UserError("That's a lot of tries in a short time. Please wait a little and try again.");
  }
}

/**
 * Registers the job with the escrow and moves the customer's money in.
 * Pressing pay twice, or in two tabs, lands on the same two transactions.
 */
export async function payForJob(job: Job, userId: string): Promise<"paid" | "pending"> {
  if (job.funded_at) return "paid";
  if (job.status !== "awaiting_payment") throw new UserError("This job isn't waiting for a payment.");
  if (!canTakeWork()) throw new UserError("We can't start new work right now, so we haven't taken a payment. Please try again later.");
  const wallet = await ensureWallet(job.business_id);
  const createKey = `job:${job.id}:create`, fundKey = `job:${job.id}:fund`;
  const [oldCreate, oldFund] = await Promise.all([getTxByKey(createKey), getTxByKey(fundKey)]);
  if (!oldFund || oldFund.status === "failed") {
    const balance = await usdcBalance(wallet.address);
    if (balance < BigInt(job.price)) {
      throw new UserError(`Your balance is ${formatMoney(balance)} and this job costs ${formatMoney(job.price)}. Add test money first.`);
    }
  }
  const terms = {
    customer: wallet.address, amount: String(job.price), spend_limit: String(job.spend_limit), payment_limit: String(job.payment_limit),
    deadline: String(Math.floor(Date.now() / 1000) + WORK_DAYS * 86_400), review_seconds: String(REVIEW_DAYS * 86_400),
  };
  const create = await queueTx({
    key: createKey, kind: "create_job", source: operator().publicKey(), jobId: job.id, businessId: job.business_id, params: terms,
  });
  if (oldCreate?.status === "failed") await requeueFailed(oldCreate.id, userId, terms);
  await queueTx({
    key: fundKey, kind: "fund", source: wallet.address, jobId: job.id, businessId: job.business_id, amount: BigInt(job.price), dependsOn: create.id,
  });
  if (oldFund?.status === "failed") await requeueFailed(oldFund.id, userId);
  await audit(userId, "payment.started", job.id, job.business_id, { amount: job.price });
  return outcome(await settle(fundKey, randomUUID()));
}

function outcome(tx: ChainTx): "paid" | "pending" {
  if (tx.status === "failed") {
    throw new UserError(tx.error === "InsufficientBalance"
      ? "There isn't enough in your balance. Add test money and try again."
      : "The payment didn't go through and no money was taken. Please try again.");
  }
  return tx.status === "confirmed" ? "paid" : "pending";
}

export const TOP_UP = 200_000_000n; // $20

export async function addTestMoney(businessId: string, userId: string): Promise<"paid" | "pending"> {
  const float = testFloat();
  if (!float) throw new UserError("Instant test money isn't switched on. Use the free test-money tap instead.");
  const wallet = await ensureWallet(businessId);
  if ((await usdcBalance(wallet.address)) >= TOP_UP) throw new UserError("You already have enough test money for any job.");
  // The hour is part of the key: two clicks give one top-up.
  const key = `wallet:${businessId}:topup:${Math.floor(Date.now() / 3600_000)}`;
  const before = await getTxByKey(key);
  if (before?.status === "confirmed") throw new UserError("You can add test money once an hour.");
  if (before?.status === "failed") await requeueFailed(before.id, userId);
  await queueTx({
    key, kind: "top_up", source: float.publicKey(), businessId, amount: TOP_UP, params: { to: wallet.address },
  });
  return outcome(await settle(key, randomUUID(), 30_000));
}

export async function acceptWork(job: Job, userId: string): Promise<"paid" | "pending"> {
  const wallet = await ensureWallet(job.business_id);
  const r = await must(serviceDb().rpc("queue_accept", { p_job: job.id, p_user: userId, p_source: wallet.address }));
  if (r === "spending_open") throw new UserError("We're closing off a small payment on this job. Please try again in a few minutes.");
  if (r !== "ok") throw new UserError("This job can't be accepted right now. Refresh the page to see where it stands.");
  return outcome(await settle(`job:${job.id}:accept`, randomUUID()));
}

export async function requestChanges(job: Job, userId: string, note: string) {
  const r = await must(serviceDb().rpc("request_changes", { p_job: job.id, p_user: userId, p_note: note, p_max: MAX_REVISIONS }));
  if (r === "limit") throw new UserError(`This job includes ${MAX_REVISIONS} rounds of changes and you've used them. You can accept the work or report a problem.`);
  if (r !== "ok") throw new UserError("This job isn't open for changes right now.");
}

export async function reportProblem(job: Job, userId: string, reason: string) {
  const wallet = await ensureWallet(job.business_id);
  const r = await must(serviceDb().rpc("open_dispute", { p_job: job.id, p_user: userId, p_reason: reason, p_source: wallet.address }));
  if (r !== "ok") throw new UserError("This job is already closed or being closed.");
  await settle(`job:${job.id}:dispute`, randomUUID(), 25_000);
}

export async function ledgerFor(filter: { businessId?: string; jobId?: string }) {
  let q = serviceDb().from("ledger_entries").select("account,amount");
  if (filter.businessId) q = q.eq("business_id", filter.businessId);
  if (filter.jobId) q = q.eq("job_id", filter.jobId);
  const rows = (await must(q)) as { account: string; amount: number }[];
  const totals: Record<string, bigint> = {};
  for (const r of rows) totals[r.account] = (totals[r.account] ?? 0n) + BigInt(r.amount);
  return totals;
}
export { maybe };
