import "server-only";
import { createHash } from "node:crypto";
import type { AgentKind, Business, Deliverable, Job, JobFile, Task } from "@/lib/types";
import { maybe, must, note, serviceDb } from "../db";

export interface JobContext {
  job: Job; business: Business; files: JobFile[]; tasks: Task[];
}

export async function loadContext(jobId: string): Promise<JobContext> {
  const db = serviceDb();
  const job = (await must(db.from("jobs").select("*").eq("id", jobId).single())) as Job;
  const [business, files, tasks] = await Promise.all([
    must(db.from("businesses").select("*").eq("id", job.business_id).single()),
    must(db.from("job_files").select("*").eq("job_id", jobId)),
    must(db.from("tasks").select("*").eq("job_id", jobId).order("position")),
  ]);
  return { job, business: business as Business, files: files as JobFile[], tasks: tasks as Task[] };
}

/** The one description of the customer that every agent works from. */
export function customerBlock({ job, business: b }: JobContext): string {
  const line = (k: string, v: string) => (v.trim() ? `${k}: ${v.trim()}\n` : "");
  return `<customer>\n${line("Business name", b.name)}${line("Type of business", b.industry)}${line("What they do", b.description)}${line("Location", b.location)}${line("Their customers", b.customers)}${line("Current website", b.website)}${line("Email", b.contact_email)}${line("Phone", b.contact_phone)}Request: ${job.request}\n</customer>`;
}

/** The newest finished result from a colleague on the same job. */
export function latestOutput<T>(ctx: JobContext, agent: AgentKind): T | null {
  const done = ctx.tasks.filter((t) => t.agent === agent && t.kind === "work" && t.status === "done" && t.output);
  return (done.sort((a, b) => b.revision - a.revision)[0]?.output as T) ?? null;
}

export async function saveDeliverable(
  ctx: JobContext, task: Task,
  f: { kind: Deliverable["kind"]; title: string; fileName: string; mime: string; body: Buffer | string },
): Promise<Deliverable> {
  const db = serviceDb();
  const body = Buffer.isBuffer(f.body) ? f.body : Buffer.from(f.body);
  const path = `${ctx.job.business_id}/${ctx.job.id}/${task.id}/${f.fileName}`;
  await must(db.storage.from("files").upload(path, body, { contentType: f.mime, upsert: true }));
  // A retried step writes over its own earlier files instead of adding copies.
  return (await must(db.from("deliverables").upsert({
    job_id: ctx.job.id, business_id: ctx.job.business_id, task_id: task.id, agent: task.agent, kind: f.kind,
    title: f.title, file_name: f.fileName, path, mime: f.mime, size: body.length, revision: task.revision,
    sha256: createHash("sha256").update(body).digest("hex"),
  }, { onConflict: "path" }).select("*").single())) as Deliverable;
}

export async function readStored(path: string): Promise<Buffer> {
  const blob = (await must(serviceDb().storage.from("files").download(path))) as Blob;
  return Buffer.from(await blob.arrayBuffer());
}

export const say = (task: Task, message: string) => note(task.job_id, task.agent, message);
export const slug = (s: string) =>
  s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "bizmate";
export { maybe };
