import "server-only";
import { randomUUID } from "node:crypto";
import { formatMoney } from "@/lib/money";
import { MAX_REVISIONS, REVIEW_DAYS, WORK_DAYS } from "@/lib/services";
import type { ChainTx, Job } from "@/lib/types";
import { audit, maybe, must, serviceDb } from "./db";
import { canTakeWork } from "./env";
import { UserError } from "./errors";
import { operator, sponsor, testFloat } from "./stellar/config";
import { getTxByKey, queueTx, requeueFailed, settle } from "./stellar/driver";
import { isSmart } from "./stellar/smart-account";
import { earlierBalance, ensureWallet, payerFor, smartAccount, usdcBalance } from "./stellar/wallets";

export { UserError };

/** A customer's passkey signature over one payment step, for the account it came from. */
export interface Signed { customer: string; auth: string }

/**
 * Who a job's money comes from. Settled when the job is first registered, so a
 * job started before someone switched to a passkey stays with the old balance.
 */
export async function jobCustomer(job: Job, userId: string): Promise<string> {
  if (job.funded_at && job.customer_address) return job.customer_address;
  const create = await getTxByKey(`job:${job.id}:create`);
  if (create && create.status !== "failed") return create.params.customer!;
  if (job.funded_at) return (await ensureWallet(job.business_id)).address;
  return (await payerFor(job.business_id, userId)).address;
}

/** For passkey accounts the customer's own signature is the only way. For managed balances there is none to pass. */
function signedParams(customer: string, signed?: Signed): Record<string, string> {
  if (!isSmart(customer)) return {};
  if (!signed || signed.customer !== customer) throw new UserError("We need your passkey to do this. Please try again.");
  return { customer, auth: signed.auth };
}
const sender = (customer: string) => (isSmart(customer) ? sponsor().publicKey() : customer);

export async function limit(key: string, max: number, seconds: number) {
  if (!(await must(serviceDb().rpc("hit_rate_limit", { p_key: key, p_max: max, p_window_seconds: seconds })))) {
    throw new UserError("That's a lot of tries in a short time. Please wait a little and try again.");
  }
}

/**
 * Registers the job with the escrow and moves the customer's money in.
 * Pressing pay twice, or in two tabs, lands on the same two transactions.
 */
export async function payForJob(job: Job, userId: string, signed?: Signed): Promise<"paid" | "pending"> {
  if (job.funded_at) return "paid";
  if (job.status !== "awaiting_payment") throw new UserError("This job isn't waiting for a payment.");
  if (!canTakeWork()) throw new UserError("New work can't start right now, so no payment was made. Please try again later.");
  const customer = await jobCustomer(job, userId);
  const approval = signedParams(customer, signed);
  await (isSmart(customer) ? openAccount(userId) : ensureWallet(job.business_id));
  const createKey = `job:${job.id}:create`, fundKey = `job:${job.id}:fund`;
  const [oldCreate, oldFund] = await Promise.all([getTxByKey(createKey), getTxByKey(fundKey)]);
  if (!oldFund || oldFund.status === "failed") {
    await checkBalance(customer, job.price);
  }
  await must(serviceDb().from("jobs").update({ customer_address: customer }).eq("id", job.id).select("id"));
  const terms = {
    customer, amount: String(job.price), spend_limit: String(job.spend_limit), payment_limit: String(job.payment_limit),
    deadline: String(Math.floor(Date.now() / 1000) + WORK_DAYS * 86_400), review_seconds: String(REVIEW_DAYS * 86_400),
  };
  const create = await queueTx({
    key: createKey, kind: "create_job", source: operator().publicKey(), jobId: job.id, businessId: job.business_id, params: terms,
  });
  if (oldCreate?.status === "failed") await requeueFailed(oldCreate.id, userId, terms);
  await queueTx({
    key: fundKey, kind: "fund", source: sender(customer), jobId: job.id, businessId: job.business_id, amount: BigInt(job.price), dependsOn: create.id,
    params: approval,
  });
  if (oldFund?.status === "failed") await requeueFailed(oldFund.id, userId, approval);
  await audit(userId, "payment.started", job.id, job.business_id, { amount: job.price });
  return outcome(await settle(fundKey, randomUUID()));
}

export async function checkBalance(address: string, price: number) {
  const balance = await usdcBalance(address);
  if (balance < BigInt(price)) throw new UserError(`Your balance is ${formatMoney(balance)} and this job costs ${formatMoney(price)}. Add test USDC first.`);
}

export function outcome(tx: ChainTx): "paid" | "pending" {
  if (tx.status === "failed") {
    throw new UserError(tx.error === "InsufficientBalance"
      ? "There isn't enough in your balance. Add test USDC and try again."
      : "The testnet payment didn't go through and nothing was taken. Please try again.");
  }
  return tx.status === "confirmed" ? "paid" : "pending";
}

export const TOP_UP = 200_000_000n; // 20 test USDC

/** Finishes opening a passkey account if that hasn't happened yet. */
export async function openAccount(userId: string): Promise<string> {
  const account = await smartAccount(userId);
  if (!account) throw new UserError("Set up a passkey first.");
  if (account.ready) return account.address;
  const key = `account:${userId}`;
  const tx = await getTxByKey(key);
  if (tx?.status === "failed") await requeueFailed(tx.id, userId);
  if ((await settle(key, randomUUID(), 40_000)).status !== "confirmed") {
    throw new UserError("Your account is still being opened. Please try again in a minute.");
  }
  return account.address;
}

export async function addTestMoney(businessId: string, userId: string, job?: Job): Promise<"paid" | "pending"> {
  const float = testFloat();
  if (!float) throw new UserError("Instant test USDC isn't switched on. Use the public faucet instead.");
  const payer = await payerFor(businessId, userId);
  // A job already registered to the older balance can only be paid from there.
  const address = job?.status === "awaiting_payment" ? await jobCustomer(job, userId) : payer.address;
  if (address === payer.address && !payer.ready) await openAccount(userId);
  if ((await usdcBalance(address)) >= TOP_UP) throw new UserError("You already have enough test USDC for any job.");
  // The hour is part of the key: two clicks give one top-up.
  const key = `wallet:${address}:topup:${Math.floor(Date.now() / 3600_000)}`;
  const before = await getTxByKey(key);
  if (before?.status === "confirmed") throw new UserError("You can add test USDC once an hour.");
  if (before?.status === "failed") await requeueFailed(before.id, userId);
  await queueTx({
    key, kind: "top_up", source: float.publicKey(), businessId, amount: TOP_UP, params: { to: address },
  });
  return outcome(await settle(key, randomUUID(), 30_000));
}

export async function retryFailedSteps(job: Job, userId: string): Promise<void> {
  if (!["planning", "in_progress"].includes(job.status)) throw new UserError("This job has moved on. Refresh the page to see where it stands.");
  if (!canTakeWork()) throw new UserError("The AI service isn't connected right now. Please try again later.");
  await limit(`retry:${job.id}`, 5, 3600);
  const failed = (await must(serviceDb().from("tasks").select("id").eq("job_id", job.id).eq("status", "failed"))) as { id: string }[];
  for (const t of failed) await must(serviceDb().rpc("retry_task", { p_task: t.id, p_actor: userId }));
}

export async function acceptWork(job: Job, userId: string, signed?: Signed): Promise<"paid" | "pending"> {
  const customer = await jobCustomer(job, userId);
  const r = await must(serviceDb().rpc("queue_accept", {
    p_job: job.id, p_user: userId, p_source: sender(customer), p_params: signedParams(customer, signed),
  }));
  if (r === "spending_open") throw new UserError("We're closing off a small payment on this job. Please try again in a few minutes.");
  if (r !== "ok") throw new UserError("This job can't be accepted right now. Refresh the page to see where it stands.");
  return outcome(await settle(`job:${job.id}:accept`, randomUUID()));
}

export async function requestChanges(job: Job, userId: string, note: string) {
  const r = await must(serviceDb().rpc("request_changes", { p_job: job.id, p_user: userId, p_note: note, p_max: MAX_REVISIONS }));
  if (r === "limit") throw new UserError(`This job includes ${MAX_REVISIONS} rounds of changes and you've used them. You can accept the work or report a problem.`);
  if (r !== "ok") throw new UserError("This job isn't open for changes right now.");
}

export async function reportProblem(job: Job, userId: string, reason: string, signed?: Signed) {
  const customer = await jobCustomer(job, userId);
  const r = await must(serviceDb().rpc("open_dispute", {
    p_job: job.id, p_user: userId, p_reason: reason, p_source: sender(customer), p_params: signedParams(customer, signed),
  }));
  if (r !== "ok") throw new UserError("This job is already closed or being closed.");
  await settle(`job:${job.id}:dispute`, randomUUID(), 25_000);
}

/** Moves what is left in a business's managed balance into the same customer's own passkey account. Nowhere else. */
export async function moveBalance(businessId: string, userId: string, approvalId: string): Promise<"paid" | "pending"> {
  const [from, to] = await Promise.all([earlierBalance(businessId), openAccount(userId)]);
  if (!from) throw new UserError("There's nothing left to move.");
  const key = `move:${approvalId}`;
  await queueTx({ key, kind: "move_balance", source: from.address, businessId, userId, amount: from.amount, params: { to } });
  return outcome(await settle(key, randomUUID(), 30_000));
}

export async function ledgerFor(filter: { businessId?: string; jobId?: string }) {
  const totals: Record<string, bigint> = {};
  // Supabase returns at most 1,000 rows at a time, so read page by page.
  for (let after = 0; ;) {
    let q = serviceDb().from("ledger_entries").select("id,account,amount").gt("id", after).order("id").limit(1000);
    if (filter.businessId) q = q.eq("business_id", filter.businessId);
    if (filter.jobId) q = q.eq("job_id", filter.jobId);
    const rows = (await must(q)) as { id: number; account: string; amount: number }[];
    for (const r of rows) totals[r.account] = (totals[r.account] ?? 0n) + BigInt(r.amount);
    if (!rows.length) break;
    after = rows.at(-1)!.id;
  }
  return totals;
}
export { maybe };
