"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";
import { parseUsdc } from "@/lib/money";
import type { Job } from "@/lib/types";
import { requireStaff } from "@/server/auth";
import { audit, maybe, must, serviceDb } from "@/server/db";
import { UserError } from "@/server/jobs";
import { operator } from "@/server/stellar/config";
import { requeueFailed, settle } from "@/server/stellar/driver";
import { wakeWorker } from "@/server/worker";
import { type ActionState, attempt, uuid } from "./shared";

const done = (message: string): ActionState => { revalidatePath("/admin", "layout"); return { ok: true, message }; };
const money = (s: unknown) => {
  try { return parseUsdc(String(s ?? "")); } catch (e) { throw new UserError((e as Error).message); }
};

export async function retryTask(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { user } = await requireStaff();
    if (!(await must(serviceDb().rpc("retry_task", { p_task: uuid.parse(f.get("task")), p_actor: user.id })))) throw new UserError("That step isn't in a failed state.");
    wakeWorker();
    return done("Trying that step again.");
  });
}

export async function retryPayment(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { user } = await requireStaff("finance", "admin");
    if (!(await requeueFailed(uuid.parse(f.get("tx")), user.id))) throw new UserError("That payment isn't in a failed state.");
    wakeWorker();
    return done("Queued again.");
  });
}

export async function escalateSilence(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { user } = await requireStaff("finance", "admin");
    const job = (await must(serviceDb().from("jobs").select("*").eq("id", uuid.parse(f.get("job"))).single())) as Job;
    const r = await must(serviceDb().rpc("open_dispute", {
      p_job: job.id, p_user: null, p_reason: "The review period ended without an answer.", p_source: operator().publicKey(),
    }));
    if (r !== "ok") throw new UserError("This job is already closed.");
    await audit(user.id, "review.escalated", job.id, job.business_id);
    await settle(`job:${job.id}:dispute`, randomUUID(), 30_000);
    return done("Moved to disputes.");
  });
}

export async function saveVendor(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { user } = await requireStaff("admin");
    const v = z.object({
      name: z.string().trim().min(2, "Enter a name.").max(80),
      url: z.url("Enter the full web address.").refine((u) => u.startsWith("https://") || process.env.NODE_ENV !== "production" || u.startsWith("http://localhost"), "The address must start with https://"),
      pay_to: z.string().trim().refine((a) => StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a), "Enter a valid Stellar address."),
    }).parse(Object.fromEntries(f));
    await maybe(serviceDb().from("vendors").upsert({
      ...v, capability: "page_check", max_price: money(f.get("max_price")).toString(), agents: ["web_developer"], active: true,
    }, { onConflict: "url" }));
    await audit(user.id, "vendor.saved", null, null, v);
    return done("Service saved.");
  });
}

export async function toggleVendor(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { user } = await requireStaff("admin");
    const id = uuid.parse(f.get("vendor")), active = f.get("active") === "true";
    await maybe(serviceDb().from("vendors").update({ active }).eq("id", id));
    await audit(user.id, active ? "vendor.enabled" : "vendor.disabled", null, null, { vendor: id });
    return done(active ? "Switched on." : "Switched off.");
  });
}
