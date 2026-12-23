import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { beforeAll, expect, it } from "vitest";
import { must, serviceDb } from "@/server/db";
import { type Customer, acceptedJob, newCustomer } from "../support/fixtures";

let a: Customer, b: Customer, jobA: string;
beforeAll(async () => {
  [a, b] = await Promise.all([newCustomer("ann"), newCustomer("bob")]);
  jobA = (await acceptedJob(a)).id;
  await must(serviceDb().storage.from("files").upload(`${a.businessId}/${jobA}/secret.txt`, "private"));
  await must(serviceDb().from("wallet_keys").insert({ business_id: a.businessId, ciphertext: "x" }).select());
});

it("people see their own records", async () => {
  expect((await a.client.from("jobs").select("id")).data).toEqual([{ id: jobA }]);
  expect((await a.client.from("tasks").select("id,title").eq("job_id", jobA)).data!.length).toBeGreaterThan(1);
});
it.each(["jobs", "businesses", "proposals", "activity", "business_members"])("another business's %s are invisible", async (t) => {
  const mine = await b.client.from(t).select("*");
  expect(mine.error).toBeNull();
  expect(JSON.stringify(mine.data)).not.toContain(a.businessId);
});
it.each(["wallet_keys", "audit_logs", "agent_runs", "spend_requests", "vendors", "staff", "rate_limits"])("%s cannot be read by customers at all", async (t) => {
  expect((await a.client.from(t).select("*")).error?.code).toBe("42501");
});
it("internal columns are blocked", async () => {
  for (const [t, c] of [["tasks", "error"], ["tasks", "output"], ["chain_transactions", "signed_xdr"], ["chain_transactions", "error"]] as const) {
    expect((await a.client.from(t).select(c)).error?.code).toBe("42501");
  }
});
it("customers cannot change jobs, money or their own standing", async () => {
  expect((await a.client.from("jobs").update({ status: "completed" }).eq("id", jobA)).error).toBeTruthy();
  expect((await a.client.from("jobs").insert({ business_id: a.businessId, created_by: a.userId, title: "x", request: "0123456789" })).error).toBeTruthy();
  expect((await a.client.from("ledger_entries").insert({ account: "customer", amount: 1 })).error).toBeTruthy();
  expect((await a.client.from("staff").insert({ user_id: a.userId, role: "admin" })).error).toBeTruthy();
  expect((await a.client.from("businesses").update({ created_by: b.userId }).eq("id", a.businessId)).error).toBeTruthy();
  expect((await b.client.from("businesses").update({ name: "hacked" }).eq("id", a.businessId).select()).data).toEqual([]);
});
it("backend functions cannot be called from a browser", async () => {
  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  for (const c of [a.client, anon]) {
    for (const [fn, args] of [["confirm_chain_tx", { p_id: randomUUID(), p_ledger: 1 }], ["queue_refund", { p_job: jobA, p_actor: "x", p_source: "x" }],
      ["answer_proposal", { p_job: jobA, p_user: a.userId, p_accept: true }], ["claim_task", { p_worker: "x", p_lease_seconds: 1 }]] as const) {
      expect((await c.rpc(fn, args)).error?.code).toBe("42501");
    }
  }
});
it("files are private to the business", async () => {
  const path = `${a.businessId}/${jobA}/secret.txt`;
  expect((await a.client.storage.from("files").download(path)).error).toBeNull();
  expect((await b.client.storage.from("files").download(path)).error).toBeTruthy();
  expect((await a.client.storage.from("files").upload(`${a.businessId}/x.txt`, "x")).error).toBeTruthy();
});
it("the website files and full download stay locked until the job is complete", async () => {
  const add = async (kind: string) => {
    const path = `${a.businessId}/${jobA}/${kind}-${randomUUID()}.bin`;
    await must(serviceDb().storage.from("files").upload(path, "work"));
    const task = await must(serviceDb().from("tasks").select("id").eq("job_id", jobA).limit(1).single()) as { id: string };
    await must(serviceDb().from("deliverables").insert({ job_id: jobA, business_id: a.businessId, task_id: task.id, agent: "web_developer", kind, title: kind, file_name: `${kind}.bin`, path, mime: "application/zip", size: 4, sha256: "0".repeat(64) }).select());
    return path;
  };
  const [site, all, words] = await Promise.all(["website", "archive", "document"].map(add));
  const open = async (path: string, who = a) => !(await who.client.storage.from("files").download(path)).error;
  expect([await open(site!), await open(all!), await open(words!)]).toEqual([false, false, true]);
  const before = (await must(serviceDb().from("jobs").select("status").eq("id", jobA).single())) as { status: string };
  await must(serviceDb().from("jobs").update({ status: "completed" }).eq("id", jobA).select());
  expect([await open(site!), await open(all!), await open(site!, b)]).toEqual([true, true, false]);
  await must(serviceDb().from("jobs").update({ status: before.status }).eq("id", jobA).select());
});
