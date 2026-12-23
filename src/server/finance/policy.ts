import type { AgentKind, JobStatus, PolicyCheck } from "@/lib/types";

/**
 * The rules every spending request must pass. Plain code, no model involved,
 * and no way for a model to override a failed rule. The database repeats the
 * budget rules under a lock, and the escrow contract enforces them again.
 */
export interface PolicyInput {
  request: { agent: AgentKind; amount: bigint; payTo: string; network: string; asset: string };
  vendor: { active: boolean; payTo: string; maxPrice: bigint; agents: AgentKind[] };
  job: {
    status: JobStatus; funded: boolean; delivered: boolean; spendLimit: bigint; paymentLimit: bigint;
    /** Everything already approved or paid, including requests still in flight. */
    committed: bigint;
  };
  /** The requesting agent's own task is the one currently running. */
  taskRunning: boolean;
  recentRequests: number;
  expected: { network: string; asset: string };
}

export const MAX_REQUESTS_PER_JOB = 6;

export function checkPolicy(i: PolicyInput): { allowed: boolean; checks: PolicyCheck[] } {
  const { request: r, vendor: v, job: j } = i;
  const left = j.spendLimit - j.committed;
  const checks: PolicyCheck[] = [
    { rule: "job_is_paid_for", passed: j.status === "in_progress" && j.funded && !j.delivered,
      detail: "The job is funded and still being worked on" },
    { rule: "agent_is_working", passed: i.taskRunning, detail: "The request comes from the step that is running now" },
    { rule: "agent_may_buy", passed: v.agents.includes(r.agent), detail: "This agent may buy from this service" },
    { rule: "service_approved", passed: v.active, detail: "The service is on the approved list" },
    { rule: "payee_matches", passed: r.payTo === v.payTo, detail: "The money goes to the address on file" },
    { rule: "right_money", passed: r.network === i.expected.network && r.asset === i.expected.asset,
      detail: "The price is in test USDC on the right network" },
    { rule: "amount_valid", passed: r.amount > 0n, detail: "The amount is more than zero" },
    { rule: "price_in_range", passed: r.amount <= v.maxPrice, detail: "The price is within what we agreed for this service" },
    { rule: "payment_limit", passed: r.amount <= j.paymentLimit, detail: "Within the limit for one payment" },
    { rule: "job_budget", passed: r.amount <= left, detail: "Within what is left of the job's budget" },
    { rule: "request_rate", passed: i.recentRequests < MAX_REQUESTS_PER_JOB, detail: "Not too many requests on this job" },
  ];
  return { allowed: checks.every((c) => c.passed), checks };
}
