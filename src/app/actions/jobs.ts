"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { formatMoney } from "@/lib/money";
import { SERVICE_IDS, type Service } from "@/lib/services";
import { requireBusiness } from "@/server/auth";
import { maybe, must, serviceDb, userDb } from "@/server/db";
import { TOP_UP, UserError, addTestMoney, limit, requestChanges, retryFailedSteps } from "@/server/jobs";
import { canTakeWork } from "@/server/env";
import { ownJob } from "@/server/passkeys/approvals";
import { checkUploads, storeUploads } from "@/server/upload";
import { wakeWorker } from "@/server/worker";
import { type ActionState, attempt, uuid } from "./shared";

const theJob = (f: FormData) => ownJob(uuid.parse(f.get("job")));
const refresh = (id: string) => { revalidatePath(`/app/jobs/${id}`); revalidatePath("/app"); };

export async function submitRequest(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { user, business } = await requireBusiness();
    if (!canTakeWork()) throw new UserError("New jobs are paused, so nothing was sent. Please try again later.");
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
    const { job, userId } = await theJob(f);
    const accept = f.get("answer") === "accept";
    if (!(await must(serviceDb().rpc("answer_proposal", { p_job: job.id, p_user: userId, p_accept: accept })))) {
      throw new UserError("This proposal has already been answered.");
    }
    refresh(job.id);
  });
}

/** After a step has used up its automatic tries. Only the failed steps run again. */
export async function tryAgain(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { job, userId } = await theJob(f);
    await retryFailedSteps(job, userId);
    wakeWorker();
    refresh(job.id);
  });
}

export async function topUp(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { user, business } = await requireBusiness();
    await limit(`topup:${business.id}`, 10, 3600);
    const job = f.get("job") ? (await theJob(f)).job : undefined;
    const r = await addTestMoney(business.id, user.id, job);
    revalidatePath("/app", "layout");
    return { ok: true, message: r === "paid" ? `Added ${formatMoney(TOP_UP)}.` : "Your test USDC is on its way." };
  });
}

const words = (field: string, f: FormData) =>
  z.object({ [field]: z.string().trim().min(10, "Add a little more detail.").max(3000, "Keep this under 3,000 characters.") }).parse({ [field]: f.get(field) })[field]!;

export async function askForChanges(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { job, userId } = await theJob(f);
    await requestChanges(job, userId, words("note", f));
    wakeWorker();
    refresh(job.id);
    return { ok: true, message: "Thanks. We're on it." };
  });
}

