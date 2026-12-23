import { describe, expect, it } from "vitest";
import { type PolicyInput, checkPolicy } from "@/server/finance/policy";

const base: PolicyInput = {
  request: { agent: "web_developer", amount: 500_000n, payTo: "GSHOP", network: "stellar:testnet", asset: "CUSDC" },
  vendor: { active: true, payTo: "GSHOP", maxPrice: 1_000_000n, agents: ["web_developer"] },
  job: { status: "in_progress", funded: true, delivered: false, spendLimit: 15_000_000n, paymentLimit: 7_500_000n, committed: 0n },
  taskRunning: true, recentRequests: 0, expected: { network: "stellar:testnet", asset: "CUSDC" },
};
type Patch = { [K in keyof PolicyInput]?: PolicyInput[K] extends object ? Partial<PolicyInput[K]> : PolicyInput[K] };
const run = (p: Patch = {}) => {
  const i = structuredClone(base) as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(p)) i[k] = v && typeof v === "object" ? { ...(i[k] as object), ...v } : v;
  const r = checkPolicy(i as unknown as PolicyInput);
  return { ...r, failed: r.checks.filter((c) => !c.passed).map((c) => c.rule) };
};

describe("spending rules", () => {
  it("lets a normal request through", () => expect(run()).toMatchObject({ allowed: true, failed: [] }));
  it.each<[string, Patch, string]>([
    ["job not paid for", { job: { funded: false } }, "job_is_paid_for"],
    ["work already delivered", { job: { delivered: true } }, "job_is_paid_for"],
    ["job in dispute", { job: { status: "disputed" } }, "job_is_paid_for"],
    ["step no longer running", { taskRunning: false }, "agent_is_working"],
    ["agent without permission", { request: { agent: "graphic_designer" } }, "agent_may_buy"],
    ["service switched off", { vendor: { active: false } }, "service_approved"],
    ["swapped payee address", { request: { payTo: "GTHIEF" } }, "payee_matches"],
    ["different token", { request: { asset: "CFAKE" } }, "right_money"],
    ["real-money network", { request: { network: "stellar:pubnet" } }, "right_money"],
    ["zero amount", { request: { amount: 0n } }, "amount_valid"],
    ["negative amount", { request: { amount: -1n } }, "amount_valid"],
    ["price went up", { request: { amount: 1_000_001n } }, "price_in_range"],
    ["too many requests", { recentRequests: 6 }, "request_rate"],
    ["budget used up", { job: { committed: 14_600_000n } }, "job_budget"],
  ])("stops: %s", (_n, patch, rule) => {
    const r = run(patch);
    expect(r.allowed).toBe(false);
    expect(r.failed).toContain(rule);
  });
  it("treats limits as inclusive to the last unit", () => {
    expect(run({ job: { committed: 14_500_000n } }).allowed).toBe(true);
    expect(run({ job: { committed: 14_500_001n } }).allowed).toBe(false);
    expect(run({ job: { paymentLimit: 500_000n } }).allowed).toBe(true);
    expect(run({ job: { paymentLimit: 499_999n } }).failed).toEqual(["payment_limit"]);
  });
});
