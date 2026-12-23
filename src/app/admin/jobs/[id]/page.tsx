import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { escalateSilence, retryPayment, retryTask } from "@/app/actions/admin";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Approve } from "@/components/passkey/approve";
import { Stat, Table } from "@/components/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AGENT_LABEL, JOB_STATUS } from "@/lib/labels";
import { formatMoney, toDecimalString } from "@/lib/money";
import { REVIEW_DAYS } from "@/lib/services";
import type { ChainTx, Deliverable, Dispute, Job, SpendRequest, Task } from "@/lib/types";
import { formatTime } from "@/lib/utils";
import { requireStaff } from "@/server/auth";
import { maybe, must, serviceDb } from "@/server/db";
import { ledgerFor } from "@/server/jobs";
import { activeKeys } from "@/server/passkeys/keys";
import { stellarEnv } from "@/server/env";
import { explorerTx } from "@/lib/testnet";
import { readJob } from "@/server/stellar/escrow";

export const metadata: Metadata = { title: "Job, staff" };
export const maxDuration = 90;

export default async function AdminJob({ params }: { params: Promise<{ id: string }> }) {
  const { user, role } = await requireStaff();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = serviceDb();
  const job = (await maybe(db.from("jobs").select("*, businesses(name)").eq("id", id).maybeSingle())) as (Job & { businesses: { name: string } }) | null;
  if (!job) notFound();
  const [tasks, txs, spends, dispute, files, runs, audit, ledger, chain] = await Promise.all([
    must(db.from("tasks").select("*").eq("job_id", id).order("position")) as Promise<Task[]>,
    must(db.from("chain_transactions").select("*").eq("job_id", id).order("created_at")) as Promise<ChainTx[]>,
    must(db.from("spend_requests").select("*").eq("job_id", id).order("created_at")) as Promise<SpendRequest[]>,
    maybe(db.from("disputes").select("*").eq("job_id", id).maybeSingle()) as Promise<Dispute | null>,
    must(db.from("deliverables").select("*").eq("job_id", id).order("created_at")) as Promise<Deliverable[]>,
    must(db.from("agent_runs").select("*").eq("job_id", id).order("id")) as Promise<{ id: number; agent: string; step: string; model: string; input_tokens: number; output_tokens: number; duration_ms: number; error: string | null }[]>,
    must(db.from("audit_logs").select("*").eq("job_id", id).order("id", { ascending: false }).limit(100)) as Promise<{ id: number; actor: string; action: string; detail: object; created_at: string }[]>,
    ledgerFor({ jobId: id }),
    stellarEnv.ready() ? readJob(id).catch(() => undefined) : Promise.resolve(undefined),
  ]);
  const finance = role !== "support", by = (await activeKeys(user.id)).length ? "passkey" as const : "password" as const;
  const held = ledger.escrow ?? 0n;
  const onChain = chain && ["Funded", "Delivered", "Disputed"].includes(chain.status) ? chain.amount - chain.spent : 0n;
  const silent = job.status === "review" && Date.parse(job.delivered_at!) + REVIEW_DAYS * 86_400_000 < new Date().getTime();
  return (
    <div className="grid gap-9">
      <header><p className="num text-pencil">Job {job.number}, {job.businesses.name}</p><h1 className="mt-1 text-3xl">{job.title}</h1>
        <div className="mt-3 flex gap-2"><Badge tone={JOB_STATUS[job.status].tone}>{JOB_STATUS[job.status].label}</Badge>{job.needs_help && <Badge tone="red">Needs help</Badge>}</div></header>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Price" value={formatMoney(job.price)} /><Stat label="Held, by our books" value={formatMoney(held)} />
        <Stat label="Held, by the contract" value={chain === undefined ? "Couldn't check" : chain === null ? "Not registered" : `${formatMoney(onChain)} (${chain.status})`} alert={Boolean(chain) && onChain !== held} />
        <Stat label="Outside services" value={`${formatMoney(chain?.spent ?? 0n)} of ${formatMoney(job.spend_limit)}`} />
      </dl>

      {job.status === "disputed" && dispute && (
        <section className="sheet sheet-pink p-6"><h2 className="text-xl">Dispute</h2><p className="mt-2 max-w-prose whitespace-pre-line">{dispute.reason}</p>
          {dispute.decided_at ? <p className="mt-3 font-semibold">Decided: {formatMoney(dispute.refund_amount ?? 0)} back to the customer. Waiting for the payout to confirm.</p> : finance ? (
            <div className="mt-5"><Approve ask={{ kind: "staff_payout", job: id, refund: "", note: "" }} by={by} trigger={<Button>Decide</Button>} title="Decide this dispute" text="This pays out what is held and can't be undone."
              blanks={[{ name: "refund", short: true, label: "Give back to the customer (test USDC)", hint: `From 0 to ${toDecimalString(held).replace(/0+$/, "").replace(/\.$/, "")}. The rest goes to the prototype's treasury account.` }, { name: "note", label: "Reason", hint: "The customer reads this." }]} confirm="Decide and pay out" busyText="Paying out…" /></div>) : <p className="mt-3 font-semibold">Someone from finance needs to decide this.</p>}
        </section>
      )}
      {finance && (["in_progress", "review"].includes(job.status)) && (
        <section className="flex flex-wrap items-start gap-4">
          <Approve ask={{ kind: "staff_refund", job: id }} by={by} trigger={<Button variant="destructive">Refund {formatMoney(held)} and close</Button>} title="Refund this job" text="The customer gets back everything still held, and the job closes." rows={[["Back to the customer", formatMoney(held)]]} confirm="Refund and close" busyText="Refunding…" />
          {silent && <ActionForm action={escalateSilence} hidden={{ job: id }} className="grid gap-2"><SubmitButton variant="outline">No answer from customer, open a dispute</SubmitButton></ActionForm>}
        </section>
      )}

      <section><h2 className="mb-3 text-xl">Steps</h2><Table empty="No steps." head={["Step", "Agent", "Status", "Tries", "Error", ""]} rows={tasks.map((t) => ({ key: t.id, cells: [t.title, AGENT_LABEL[t.agent], t.status, t.attempts, <span key="e" className="block max-w-md text-sm break-words text-red">{t.error}</span>,
        t.status === "failed" && <ActionForm key="r" action={retryTask} hidden={{ task: t.id }}><SubmitButton size="sm" variant="outline">Try again</SubmitButton></ActionForm>] }))} /></section>
      <section><h2 className="mb-3 text-xl">Payments</h2><Table empty="No payments." head={["What", "Amount", "Status", "Transaction", "Error", ""]} rows={txs.map((t) => ({ key: t.id, cells: [t.kind, formatMoney(t.amount), t.status, t.tx_hash && <a key="h" className="link" href={explorerTx(t.tx_hash)} target="_blank" rel="noopener noreferrer">{t.tx_hash.slice(0, 10)}…</a>, t.error,
        finance && t.status === "failed" && <ActionForm key="r" action={retryPayment} hidden={{ tx: t.id }}><SubmitButton size="sm" variant="outline">Try again</SubmitButton></ActionForm>] }))} /></section>
      <section><h2 className="mb-3 text-xl">Spending requests</h2><Table empty="The agents haven't asked to buy anything." head={["Agent", "Reason", "Amount", "Status", "Decided by", "CFO's note", "Rules"]} rows={spends.map((s) => ({ key: s.id, cells: [AGENT_LABEL[s.agent], s.purpose, formatMoney(s.amount), s.status, s.decided_by, s.cfo_reason, `${s.checks.filter((c) => c.passed).length} of ${s.checks.length} passed`] }))} /></section>
      <section><h2 className="mb-3 text-xl">Files</h2><Table empty="Nothing delivered yet." head={["File", "Agent", "Round", "Made"]} rows={files.map((f) => ({ key: f.id, cells: [<a key="f" className="link" href={`/api/files/${f.id}`}>{f.file_name}</a>, AGENT_LABEL[f.agent], f.revision, formatTime(f.created_at)] }))} /></section>
      <section><h2 className="mb-3 text-xl">Model calls</h2><Table empty="No model calls." right={[3, 4, 5]} head={["Agent", "Step", "Model", "In", "Out", "Seconds", "Error"]} rows={runs.map((r) => ({ key: String(r.id), cells: [r.agent, r.step, r.model, r.input_tokens, r.output_tokens, (r.duration_ms / 1000).toFixed(1), r.error] }))} /></section>
      <section><h2 className="mb-3 text-xl">Audit log</h2><Table empty="Nothing logged." head={["When", "Action", "By", "Detail"]} rows={audit.map((a) => ({ key: String(a.id), cells: [formatTime(a.created_at), a.action, a.actor.slice(0, 12), <code key="d" className="block max-w-xl text-xs break-all">{JSON.stringify(a.detail)}</code>] }))} /></section>
    </div>
  );
}
