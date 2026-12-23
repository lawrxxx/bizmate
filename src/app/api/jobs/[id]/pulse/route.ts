import { getUser } from "@/server/auth";
import { maybe, userDb } from "@/server/db";
import { pendingWork, wakeWorker } from "@/server/worker";

/**
 * The job page asks this every few seconds. The answer changes when anything on
 * the job changes. If work is due, it also gives the worker a nudge, so an
 * open page keeps things moving even if a background run was lost.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await getUser())) return Response.json({ error: "Sign in first" }, { status: 401 });
  const db = await userDb();
  const [job, last, tasks] = await Promise.all([
    maybe(db.from("jobs").select("updated_at,status").eq("id", id).maybeSingle()),
    maybe(db.from("activity").select("id").eq("job_id", id).order("id", { ascending: false }).limit(1).maybeSingle()),
    maybe(db.from("tasks").select("status").eq("job_id", id).order("position")),
  ]);
  if (!job) return Response.json({ error: "Not found" }, { status: 404 });
  if ((await pendingWork(id)).due) wakeWorker();
  const version = [job.updated_at, last?.id ?? 0, (tasks ?? []).map((t) => t.status[0]).join("")].join("|");
  return Response.json({ version }, { headers: { "cache-control": "no-store" } });
}
