"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { SERVICE_IDS, type Service } from "@/lib/services";
import type { Job } from "@/lib/types";
import { requireBusiness } from "@/server/auth";
import { maybe, must, serviceDb, userDb } from "@/server/db";
import { UserError, acceptWork, addTestMoney, limit, payForJob, reportProblem, requestChanges } from "@/server/jobs";
import { checkUploads, storeUploads } from "@/server/upload";
import { wakeWorker } from "@/server/worker";
import { type ActionState, attempt, uuid } from "./shared";

/** Row-level security decides: another business's job simply isn't found. */
async function ownJob(f: FormData): Promise<{ job: Job; userId: string }> {
  const { user } = await requireBusiness();
  const id = uuid.parse(f.get("job"));
  const job = (await maybe((await userDb()).from("jobs").select("*").eq("id", id).maybeSingle())) as Job | null;
  if (!job) throw new UserError("We couldn't find that job.");
  return { job, userId: user.id };
}
const refresh = (id: string) => { revalidatePath(`/app/jobs/${id}`); revalidatePath("/app"); };

export async function submitRequest(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { user, business } = await requireBusiness();
    const v = z.object({
      id: uuid,
      request: z.string().trim().min(20, "Tell us a little more, a sentence or two is enough.").max(6000, "Keep this under 6,000 characters."),
      services: z.array(z.enum(SERVICE_IDS as [Service, ...Service[]])).max(4),
    }).parse({ id: f.get("id"), request: f.get("request"), services: f.getAll("services") });
    const files = await checkUploads(f.getAll("files").filter((x): x is File => x instanceof File));
    const db = await userDb();
    // Same form sent twice: go to the job it already made.
    if (await maybe(db.from("jobs").select("id").eq("id", v.id).maybeSingle())) redirect(`/app/jobs/${v.id}`);
    await limit(`job:${business.id}`, 10, 86_400);
    await must(serviceDb().rpc("submit_job", {
      p_id: v.id, p_user: user.id, p_business: business.id, p_request: v.request, p_services: v.services,
      p_title: v.request.split(/[.\n]/)[0]!.slice(0, 80),
    }));
    if (!(await maybe(db.from("jobs").select("id").eq("id", v.id).maybeSingle()))) throw new UserError("Please refresh the page and try again.");
    await storeUploads(v.id, business.id, files);
    wakeWorker();
    redirect(`/app/jobs/${v.id}`);
  });
}

export async function answerProposal(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { job, userId } = await ownJob(f);
    const accept = f.get("answer") === "accept";
    if (!(await must(serviceDb().rpc("answer_proposal", { p_job: job.id, p_user: userId, p_accept: accept })))) {
      throw new UserError("This proposal has already been answered.");
    }
    refresh(job.id);
  });
}

export async function pay(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { job, userId } = await ownJob(f);
    await limit(`pay:${job.id}`, 20, 3600);
    const r = await payForJob(job, userId);
    wakeWorker(2);
    refresh(job.id);
    return { ok: true, message: r === "paid" ? "Payment received. We've started." : "Your payment is on its way. This page updates by itself." };
  });
}

export async function topUp(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { user, business } = await requireBusiness();
    await limit(`topup:${business.id}`, 10, 3600);
    const r = await addTestMoney(business.id, user.id);
    revalidatePath("/app", "layout");
    const job = f.get("job");
    if (typeof job === "string" && job) refresh(job);
    return { ok: true, message: r === "paid" ? "Added $20.00 of test money." : "Your test money is on its way." };
  });
}

export async function accept(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { job, userId } = await ownJob(f);
    const r = await acceptWork(job, userId);
    if (r === "pending") wakeWorker();
    refresh(job.id);
    return { ok: true, message: r === "paid" ? "Thank you. This job is complete." : "Got it. We're finishing the payment now." };
  });
}

const words = (field: string, f: FormData) =>
  z.object({ [field]: z.string().trim().min(10, "Add a little more detail.").max(3000, "Keep this under 3,000 characters.") }).parse({ [field]: f.get(field) })[field]!;

export async function askForChanges(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { job, userId } = await ownJob(f);
    await requestChanges(job, userId, words("note", f));
    wakeWorker();
    refresh(job.id);
    return { ok: true, message: "Thanks. We're on it." };
  });
}

export async function report(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { job, userId } = await ownJob(f);
    await reportProblem(job, userId, words("reason", f));
    refresh(job.id);
    return { ok: true, message: "We've paused the job and will look into it." };
  });
}
