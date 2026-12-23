import type { Metadata } from "next";
import Link from "next/link";
import { retryTask } from "@/app/actions/admin";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Table } from "@/components/table";
import { AGENT_LABEL } from "@/lib/labels";
import type { AgentKind, Task } from "@/lib/types";
import { formatTime } from "@/lib/utils";
import { requireStaff } from "@/server/auth";
import { must, serviceDb } from "@/server/db";

export const metadata: Metadata = { title: "Agents and errors, staff" };
interface Run { id: number; job_id: string; agent: string; step: string; input_tokens: number; output_tokens: number; duration_ms: number; error: string | null; created_at: string }

export default async function Team() {
  await requireStaff();
  const db = serviceDb();
  const since = new Date(new Date().getTime() - 7 * 86_400_000).toISOString();
  const [tasks, runs] = await Promise.all([
    must(db.from("tasks").select("*").in("status", ["running", "ready", "failed"]).order("created_at", { ascending: false }).limit(100)) as Promise<Task[]>,
    must(db.from("agent_runs").select("*").gt("created_at", since).order("id", { ascending: false }).limit(1000)) as Promise<Run[]>,
  ]);
  const label = (a: string) => AGENT_LABEL[a as AgentKind] ?? (a === "cfo" ? "CFO" : a);
  const by = (["coordinator", "research_analyst", "content_strategist", "graphic_designer", "web_developer", "cfo"]).map((a) => {
    const mine = runs.filter((r) => r.agent === a);
    return { key: a, cells: [label(a), mine.length, mine.filter((r) => r.error).length, mine.reduce((n, r) => n + r.input_tokens + r.output_tokens, 0).toLocaleString("en-US"),
      mine.length ? (mine.reduce((n, r) => n + r.duration_ms, 0) / mine.length / 1000).toFixed(1) : "–"] };
  });
  const link = (id: string) => <Link className="link" href={`/admin/jobs/${id}`}>Open job</Link>;
  return (
    <div className="grid gap-9">
      <div><h1 className="text-3xl">Agents and errors</h1><p className="mt-1 text-pencil">Model use over the last 7 days, up to the latest 1,000 calls.</p></div>
      <Table empty="" right={[1, 2, 3, 4]} head={["Agent", "Calls", "Errors", "Tokens", "Average seconds"]} rows={by} />
      <section><h2 className="mb-3 text-xl">Open and failed steps</h2><Table empty="Nothing is running or stuck." head={["Step", "Agent", "Status", "Tries", "Error", "Job", ""]} rows={tasks.map((t) => ({ key: t.id, cells: [t.title, label(t.agent), t.status, t.attempts, <span key="e" className="block max-w-md text-sm break-words text-red">{t.error}</span>, link(t.job_id),
        t.status === "failed" && <ActionForm key="r" action={retryTask} hidden={{ task: t.id }}><SubmitButton size="sm" variant="outline">Try again</SubmitButton></ActionForm>] }))} /></section>
      <section><h2 className="mb-3 text-xl">Recent model errors</h2><Table empty="No errors in the last 7 days." head={["When", "Agent", "Step", "Error", "Job"]} rows={runs.filter((r) => r.error).slice(0, 50).map((r) => ({ key: String(r.id), cells: [formatTime(r.created_at), label(r.agent), r.step, <span key="e" className="block max-w-lg break-words">{r.error}</span>, link(r.job_id)] }))} /></section>
    </div>
  );
}
