import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { Keypair } from "@stellar/stellar-sdk";
import type { Job } from "@/lib/types";
import { buildTasks, priceFor } from "@/server/agents/coordinator";
import { must, serviceDb } from "@/server/db";
import { ensureWallet } from "@/server/stellar/wallets";
import { queueTx, settle } from "@/server/stellar/driver";
import { testFloat } from "@/server/stellar/config";

export async function newCustomer(label: string) {
  const email = `${label}-${randomUUID().slice(0, 8)}@test.local`;
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signUp({ email, password: "a-long-password", options: { data: { full_name: label } } });
  if (error) throw error;
  const userId = data.user!.id;
  const businessId = (await must(serviceDb().rpc("create_business", { p_user: userId, p: { name: `${label} Ltd`, industry: "Bakery" } }))) as string;
  return { client, email, userId, businessId };
}
export type Customer = Awaited<ReturnType<typeof newCustomer>>;

export async function fundWallet(c: Customer, amount = 400_000_000n) {
  const w = await ensureWallet(c.businessId);
  const key = `test:${randomUUID()}`;
  await queueTx({ key, kind: "top_up", source: testFloat()!.publicKey(), businessId: c.businessId, amount, params: { to: w.address } });
  const tx = await settle(key, "test");
  if (tx.status !== "confirmed") throw new Error(`top-up: ${tx.error}`);
  return w;
}

export const getJob = async (id: string) => (await must(serviceDb().from("jobs").select("*").eq("id", id).single())) as Job;

/** A job whose proposal has been accepted and is waiting for payment. */
export async function acceptedJob(c: Customer) {
  const db = serviceDb(), id = randomUUID(), p = priceFor(["research"]);
  await must(db.rpc("submit_job", { p_id: id, p_user: c.userId, p_business: c.businessId, p_title: "Test", p_request: "Research my market please", p_services: ["research"] }));
  await must(db.from("tasks").update({ status: "done" }).eq("job_id", id).select("id"));
  await must(db.rpc("save_proposal", {
    p_job: id, p_title: "Test research", p_services: ["research"], p_summary: "s", p_deliverables: ["report"], p_assumptions: [], p_line_items: p.line_items,
    p_price: p.price.toString(), p_spend_limit: p.spendLimit.toString(), p_payment_limit: p.paymentLimit.toString(), p_tasks: buildTasks(["research"], {}),
  }));
  await must(db.rpc("answer_proposal", { p_job: id, p_user: c.userId, p_accept: true }));
  return getJob(id);
}
export const newAddress = () => Keypair.random().publicKey();
