import "server-only";
import { z } from "zod";
import { formatMoney } from "@/lib/money";
import type { PolicyCheck } from "@/lib/types";
import { askJson } from "../agents/llm";

const Opinion = z.object({
  decision: z.enum(["approve", "hold"]),
  reason: z.string().min(10).max(300),
});

/** Up to this much (in USDC units), a request that passes every rule goes ahead even if the model is unavailable. */
export const SMALL_PAYMENT = 1_000_000n; // 0.10 test USDC

/**
 * The AI CFO's judgement on a request that has ALREADY passed every rule. It
 * can hold a payment for a person to look at. It cannot approve one that
 * failed a rule, change the amount, or touch a key.
 */
export async function cfoReview(i: {
  jobId: string; taskId: string; jobTitle: string; agent: string; vendor: string; purpose: string;
  amount: bigint; budget: bigint; committed: bigint; checks: PolicyCheck[]; earlier: string[];
}): Promise<{ approve: boolean; by: "cfo" | "rules"; reason: string }> {
  try {
    const o = await askJson({
      jobId: i.jobId, taskId: i.taskId, agent: "cfo", step: "Review a payment", schema: Opinion, maxTokens: 1200,
      system: "You are the finance lead. You look after customers' funds. Approve a purchase that clearly helps this job and is not a repeat. Hold anything that looks unnecessary, duplicated or odd, so a person can look at it.",
      prompt: `Job: ${i.jobTitle}\nAsked by: ${i.agent}\nService: ${i.vendor}\n<material>Reason given: ${i.purpose}</material>\nAmount: ${formatMoney(i.amount)}\nBudget for outside services: ${formatMoney(i.budget)}, already used: ${formatMoney(i.committed)}\nEarlier purchases on this job: ${i.earlier.join("; ") || "none"}\nEvery fixed rule has passed: ${i.checks.map((c) => c.rule).join(", ")}`,
    });
    return { approve: o.decision === "approve", by: "cfo", reason: o.reason };
  } catch {
    return i.amount <= SMALL_PAYMENT
      ? { approve: true, by: "rules", reason: "Small payment that passed every rule. The finance review was unavailable" }
      : { approve: false, by: "rules", reason: "The finance review was unavailable, so a person needs to look at this" };
  }
}
