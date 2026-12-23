import "server-only";
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import type { Task } from "@/lib/types";
import { loadContext, type JobContext } from "./agents/context";
import { runContent } from "./agents/content";
import { runHandover, runPlan, runRevise } from "./agents/coordinator";
import { runDesign } from "./agents/design";
import { runResearch } from "./agents/research";
import { runWeb } from "./agents/web";
import { maybe, must, note, serviceDb } from "./db";
import { appEnv, stellarEnv } from "./env";
import { reconcileSpending } from "./finance/spending";
import { driveNext } from "./stellar/driver";

const TASK_LEASE_SECONDS = 330; // a little longer than the host lets one run last

/** Wakes the worker after the current response has been sent. */
export function wakeWorker(times = 1) {
  after(async () => { await callWorker(times); });
}

async function callWorker(times: number) {
  const e = appEnv.read();
  await Promise.allSettled(Array.from({ length: times }, () => fetch(new URL("/api/worker", e.APP_URL), {
    method: "POST", headers: { authorization: `Bearer ${e.CRON_SECRET}` }, signal: AbortSignal.timeout(10_000),
  })));
}

/**
 * One turn of the worker: push payments along, then do at most one piece of
 * work. All state is in the database, so it does not matter which server runs
 * it, how many run at once, or whether one dies half way.
 */
export async function workerTurn(): Promise<{ ran: string | null }> {
  const db = serviceDb();
  const worker = randomUUID();
  await must(db.rpc("fail_exhausted_tasks"));
  await maybe(db.rpc("tidy_sign_in"));
  if (stellarEnv.ready()) {
    for (let i = 0; i < 5 && (await driveNext(worker)); i++);
    await reconcileSpending();
  }
  const task = ((await must(db.rpc("claim_task", { p_worker: worker, p_lease_seconds: TASK_LEASE_SECONDS }))) as Task[])[0];
  if (task) await runTask(task, worker);
  return { ran: task ? `${task.agent}:${task.kind}` : null };
}

const OPENING: Partial<Record<Task["agent"], string>> = {
  research_analyst: "Started looking into your market.",
  content_strategist: "Started writing.",
  graphic_designer: "Started on the design.",
  web_developer: "Started building your website.",
};

async function runTask(task: Task, worker: string) {
  const db = serviceDb();
  try {
    const ctx = await loadContext(task.job_id);
    const okToWork = task.kind === "plan" ? ctx.job.status === "planning" : ctx.job.status === "in_progress";
    if (!okToWork) {
      await maybe(db.from("tasks").update({ status: "cancelled", lease_until: null }).eq("id", task.id).eq("worker", worker));
      return;
    }
    if (task.attempts === 1 && task.kind === "work") await note(task.job_id, task.agent, OPENING[task.agent] ?? "Started.");
    const output = await perform(ctx, task, worker);
    await must(db.rpc("complete_task", { p_task: task.id, p_worker: worker, p_output: output }));
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`task ${task.id} (${task.agent}) attempt ${task.attempts}: ${message}`);
    await must(db.rpc("fail_task", { p_task: task.id, p_worker: worker, p_error: message, p_retry: true }));
  }
}

function perform(ctx: JobContext, task: Task, worker: string): Promise<unknown> {
  if (task.kind === "plan") return runPlan(ctx, task);
  if (task.kind === "revise") return runRevise(ctx, task);
  if (task.kind === "handover") return runHandover(ctx, task, worker);
  switch (task.agent) {
    case "research_analyst": return runResearch(ctx, task);
    case "content_strategist": return runContent(ctx, task);
    case "graphic_designer": return runDesign(ctx, task);
    case "web_developer": return runWeb(ctx, task);
    case "coordinator": throw new Error("Unknown task");
  }
}

/** How much is waiting right now, and how soon the next thing is due. */
export async function pendingWork(jobId?: string): Promise<{ due: number; nextInMs: number | null }> {
  const db = serviceDb();
  let tasks = db.from("tasks").select("run_after").eq("status", "ready");
  let txs = db.from("chain_transactions").select("run_after,lease_until").in("status", ["queued", "submitted"]).neq("kind", "service_payment");
  if (jobId) { tasks = tasks.eq("job_id", jobId); txs = txs.eq("job_id", jobId); }
  const now = Date.now();
  const rows = [...((await must(tasks.limit(20))) as { run_after: string; lease_until?: string | null }[]),
    ...((await must(txs.limit(20))) as { run_after: string; lease_until: string | null }[])]
    .map((r) => Math.max(Date.parse(r.run_after), r.lease_until ? Date.parse(r.lease_until) : 0) - now);
  const later = rows.filter((ms) => ms > 0);
  return { due: rows.length - later.length, nextInMs: later.length ? Math.min(...later) : null };
}

/** Passes the baton: one more run for each thing that is ready, up to three at once. */
export async function continueWork() {
  const p = await pendingWork();
  if (p.due) return callWorker(Math.min(3, p.due));
  if (p.nextInMs !== null && p.nextInMs < 50_000) {
    await new Promise((r) => setTimeout(r, p.nextInMs! + 200));
    return callWorker(1);
  }
}
