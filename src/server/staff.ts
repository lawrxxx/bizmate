import "server-only";
import { randomUUID } from "node:crypto";
import { parseUsdc } from "@/lib/money";
import { must, serviceDb } from "./db";
import { UserError } from "./jobs";
import { arbiter, operator } from "./stellar/config";
import { settle } from "./stellar/driver";

export const staffMoney = (s: string) => {
  try { return parseUsdc(s); } catch (e) { throw new UserError((e as Error).message); }
};

export async function decideDispute(staff: string, job: string, refund: string, note: string): Promise<string> {
  const r = await must(serviceDb().rpc("decide_dispute", {
    p_job: job, p_staff: staff, p_refund: staffMoney(refund).toString(), p_note: note, p_source: arbiter().publicKey(),
  }));
  if (r === "bad_amount") throw new UserError("The refund can't be more than what is held.");
  if (r !== "ok") throw new UserError("This dispute has already been decided.");
  const tx = await settle(`job:${job}:resolve`, randomUUID(), 40_000);
  return tx.status === "confirmed" ? "Decision paid out." : "Decision saved. The payout is on its way.";
}

export async function refundJob(staff: string, job: string): Promise<string> {
  const r = await must(serviceDb().rpc("queue_refund", { p_job: job, p_actor: staff, p_source: operator().publicKey() }));
  if (r === "spending_open") throw new UserError("An outside payment is still open on this job. Try again in a few minutes.");
  if (r !== "ok") throw new UserError("There is nothing to refund on this job.");
  const tx = await settle(`job:${job}:refund`, randomUUID(), 40_000);
  return tx.status === "confirmed" ? "Refunded." : "The refund is on its way.";
}
