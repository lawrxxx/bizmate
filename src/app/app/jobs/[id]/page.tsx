import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { answerProposal, askForChanges, topUp } from "@/app/actions/jobs";
import { ActionForm, AreaField, SubmitButton } from "@/components/action-form";
import { Files } from "@/components/job/files";
import { Pulse } from "@/components/job/pulse";
import { Steps } from "@/components/job/steps";
import { Approve } from "@/components/passkey/approve";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { AGENT_LABEL, JOB_STATUS, TX_LABEL } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { MAX_REVISIONS } from "@/lib/services";
import type { Activity, ChainTx, Deliverable, Dispute, Job, JobFile, Proposal, TaskView } from "@/lib/types";
import { cn, formatDate, formatTime } from "@/lib/utils";
import { latestDeliverables } from "@/server/agents/coordinator";
import { requireBusiness } from "@/server/auth";
import { maybe, must, userDb } from "@/server/db";
import { canTakeWork, stellarEnv } from "@/server/env";
import { TOP_UP, jobCustomer } from "@/server/jobs";
import { activeKeys } from "@/server/passkeys/keys";
import { previewToken } from "@/server/preview";
import { explorerTx, testFloat } from "@/server/stellar/config";
import { usdcBalance } from "@/server/stellar/wallets";

export const metadata: Metadata = { title: "Job" };
export const maxDuration = 90;
const TASK_COLUMNS = "id,job_id,agent,kind,title,position,revision,status,started_at,finished_at";

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireBusiness();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await userDb();
  const job = (await maybe(db.from("jobs").select("*").eq("id", id).maybeSingle())) as Job | null;
  if (!job) notFound();
  const [proposal, tasks, activity, deliverables, txs, dispute, files, keys] = await Promise.all([
    maybe(db.from("proposals").select("*").eq("job_id", id).maybeSingle()) as Promise<Proposal | null>,
    must(db.from("tasks").select(TASK_COLUMNS).eq("job_id", id).order("position")) as unknown as Promise<TaskView[]>,
    must(db.from("activity").select("*").eq("job_id", id).order("id", { ascending: false }).limit(60)) as Promise<Activity[]>,
    must(db.from("deliverables").select("*").eq("job_id", id).order("created_at")) as Promise<Deliverable[]>,
    must(db.from("chain_transactions").select("id,kind,amount,status,tx_hash,created_at,confirmed_at").eq("job_id", id).order("created_at")) as unknown as Promise<ChainTx[]>,
    maybe(db.from("disputes").select("*").eq("job_id", id).maybeSingle()) as Promise<Dispute | null>,
    must(db.from("job_files").select("*").eq("job_id", id)) as Promise<JobFile[]>,
    activeKeys(user.id),
  ]);

  const steps = tasks.filter((t) => t.kind !== "plan" && t.kind !== "revise" && t.revision === job.revision);
  const shown = latestDeliverables(deliverables);
  const site = shown.find((d) => d.kind === "website");
  const preview = site ? `/preview/${previewToken(`${job.business_id}/${job.id}/${site.task_id}/site`)}/index.html` : null;
  const paying = txs.some((t) => t.kind === "fund" && ["queued", "submitted"].includes(t.status));
  const closing = txs.some((t) => t.kind === "accept" && ["queued", "submitted"].includes(t.status));
  const active = ["planning", "in_progress", "disputed"].includes(job.status) || paying || closing;
  const receipts = txs.filter((t) => t.status === "confirmed" && t.amount > 0);
  const status = JOB_STATUS[job.status];
  const balance = job.status === "awaiting_payment" && stellarEnv.ready() ? await jobCustomer(job, user.id).then(usdcBalance).catch(() => null) : 0n;
  const by = keys.length ? "passkey" as const : "password" as const;

  return (
    <>
      <Pulse jobId={id} active={active} />
      <header className="mb-7">
        <div className="flex flex-wrap items-start justify-between gap-3"><h1 className="max-w-3xl text-4xl">{job.title}</h1><Badge tone={status.tone} className="mt-1.5 text-base">{status.label}</Badge></div>
        <dl className="num mt-4 flex flex-wrap gap-x-8 gap-y-1 text-pencil">
          {[["Job number", String(job.number)], ["Asked for", formatDate(job.created_at)], ...(job.price ? [["Price", formatMoney(job.price)]] : []), ...(job.closed_at ? [["Closed", formatDate(job.closed_at)]] : [])].map(([k, v]) => (
            <div key={k} className="flex gap-2"><dt>{k}</dt><dd className="font-semibold text-ink">{v}</dd></div>
          ))}
        </dl>
      </header>

      <div className="grid items-start gap-7 lg:grid-cols-[1fr_20rem]">
        <div className="grid min-w-0 gap-7">
          <NextStep />
          {shown.length > 0 && <Files files={shown} preview={preview} />}
          {proposal && !["proposed", "awaiting_payment"].includes(job.status) && steps.length > 0 && job.status !== "declined" && (
            <section className="sheet" aria-labelledby="steps-title"><h2 id="steps-title" className="border-b border-rule px-5 py-3 text-xl">{job.revision ? `Changes, round ${job.revision}` : "The work"}</h2><Steps tasks={steps} /></section>
          )}
          {proposal && <ProposalSheet p={proposal} />}
        </div>

        <aside className="grid gap-7">
          {(receipts.length > 0 || job.funded_at) && (
            <section className="sheet" aria-labelledby="money-title">
              <h2 id="money-title" className="border-b border-rule px-5 py-3 text-xl">Money</h2>
              <ul className="px-5">
                {receipts.map((t) => (
                  <li key={t.id} className="border-b border-hair py-3 last:border-0">
                    <div className="flex justify-between gap-3"><span className="font-semibold">{TX_LABEL[t.kind]}</span><span className="num">{formatMoney(t.amount)}</span></div>
                    <div className="label flex justify-between gap-3"><span>{formatTime(t.confirmed_at!)}</span><a className="link" href={explorerTx(t.tx_hash!)} target="_blank" rel="noopener noreferrer">Receipt</a></div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="sheet" aria-labelledby="activity-title">
            <h2 id="activity-title" className="border-b border-rule px-5 py-3 text-xl">What&apos;s happened</h2>
            <ol className="max-h-[32rem] overflow-y-auto px-5" tabIndex={0} aria-label="Job history">
              {activity.map((a) => (
                <li key={a.id} className="border-b border-hair py-3 last:border-0"><p className="text-[0.9375rem]">{a.message}</p><p className="label num">{a.agent ? `${AGENT_LABEL[a.agent]}, ` : ""}{formatTime(a.created_at)}</p></li>
              ))}
            </ol>
          </section>
          <section className="sheet px-5 py-4" aria-labelledby="ask-title">
            <h2 id="ask-title" className="text-xl">What you asked for</h2>
            <p className="mt-2 text-[0.9375rem] whitespace-pre-line">{job.request}</p>
            {files.length > 0 && <p className="label mt-3">Attached: {files.map((f) => f.name).join(", ")}</p>}
          </section>
        </aside>
      </div>
    </>
  );

  function NextStep() {
    const hidden = { job: job!.id };
    if (job!.status === "awaiting_payment") {
      const enough = balance !== null && balance >= BigInt(job!.price);
      return (
        <section className="sheet sheet-yellow p-6">
          <h2 className="text-2xl">{paying ? "Your payment is on its way" : `Pay ${formatMoney(job!.price)} to start`}</h2>
          <p className="mt-2 max-w-prose">{paying ? "This usually takes a few seconds. The page updates by itself." : "We hold your money in a locked account for this job. It's only released to us when you accept the finished work."}</p>
          {!paying && (
            <div className="mt-5 grid gap-4">
              <p className="num">Your balance: <strong>{balance === null ? "couldn't check just now" : formatMoney(balance)}</strong></p>
              {!canTakeWork() ? <p className="font-semibold">We can&apos;t start new work right now, so payment is switched off.</p>
                : enough ? <Approve ask={{ kind: "pay", job: job!.id }} by={by} trigger={<Button size="lg" className="justify-self-start">Pay {formatMoney(job!.price)}</Button>} title="Approve this payment"
                  text="We hold this money for the job. It's released to us only when you accept the finished work." rows={[["Job", job!.title], ["You pay", formatMoney(job!.price)]]} confirm={`Approve ${formatMoney(job!.price)}`} busyText="Paying, this takes a few seconds…" />
                : testFloat() ? <ActionForm action={topUp} hidden={hidden} className="grid gap-3 justify-items-start"><SubmitButton size="lg" busy="Adding test money…">Add {formatMoney(TOP_UP)} of test money</SubmitButton></ActionForm>
                : <p>Add test money on the <a className="link text-ink" href="/app/payments">payments page</a>, then come back.</p>}
            </div>
          )}
        </section>
      );
    }
    if (job!.status === "review") {
      const left = MAX_REVISIONS - job!.revision;
      return (
        <section className="sheet sheet-yellow p-6">
          <h2 className="text-2xl">{closing ? "Finishing up" : "Take a look and tell us"}</h2>
          <p className="mt-2 max-w-prose">{closing ? "You accepted the work. We're closing the job now." : `Accepting releases the money we've been holding and closes the job. ${left > 0 ? `You can still ask for ${left === 1 ? "1 round" : `${left} rounds`} of changes.` : "You've used your rounds of changes."}`}</p>
          {!closing && (
            <div className="mt-5 flex flex-wrap items-start gap-3">
              <Approve ask={{ kind: "accept", job: job!.id }} by={by} trigger={<Button>Accept the work</Button>} title="Accept the work and release the money" text="This closes the job and can't be undone. If something isn't right, ask for changes or report a problem instead."
                rows={[["Job", job!.title], ["Price", formatMoney(job!.price)]]} confirm="Accept and release" busyText="Closing the job…" />
              {left > 0 && (
                <Dialog trigger={<Button variant="outline">Ask for changes</Button>} title="Ask for changes" description={`Tell us what to change. We'll update it and come back to you. You have ${left === 1 ? "1 round" : `${left} rounds`} left.`}>
                  <ActionForm action={askForChanges} hidden={hidden} className="grid gap-4"><AreaField name="note" label="What should be different?" required minLength={10} maxLength={3000} /><SubmitButton className="justify-self-start">Send changes</SubmitButton></ActionForm>
                </Dialog>
              )}
              <ReportProblem />
            </div>
          )}
        </section>
      );
    }
    if (job!.status === "proposed") {
      return (
        <section className="sheet sheet-yellow p-6">
          <h2 className="text-2xl">Your proposal is ready</h2>
          <p className="mt-2 max-w-prose">Read it below. If you go ahead, the next step is payment, and work starts right after.</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <ActionForm action={answerProposal} hidden={{ ...hidden, answer: "accept" }}><SubmitButton>Go ahead for {formatMoney(job!.price)}</SubmitButton></ActionForm>
            <ActionForm action={answerProposal} hidden={{ ...hidden, answer: "decline" }}><SubmitButton variant="outline">No thanks</SubmitButton></ActionForm>
          </div>
        </section>
      );
    }
    return (
      <section className={cn("sheet p-6", job!.status === "disputed" && "sheet-pink")}>
        <h2 className="text-2xl">{job!.needs_help && job!.status === "in_progress" ? "We've hit a snag" : job!.status === "in_progress" ? "We're on it" : status.label}</h2>
        <p className="mt-2 max-w-prose">{job!.needs_help && !["completed", "refunded"].includes(job!.status) ? "One step didn't work and our team has been told. Your money is still safely on hold." : job!.status === "cancelled" && activity[0] ? activity[0].message : status.next}</p>
        {dispute && <div className="mt-4 border-t border-ink/20 pt-4"><p><strong>What you told us:</strong> {dispute.reason}</p>{dispute.decision_note && <p className="mt-2"><strong>Our decision:</strong> {dispute.decision_note}{dispute.refund_amount ? ` You get back ${formatMoney(dispute.refund_amount)}.` : ""}</p>}</div>}
        {job!.status === "in_progress" && <div className="mt-2 -ml-1"><ReportProblem /></div>}
      </section>
    );
  }

  function ReportProblem() {
    return (
      <Approve ask={{ kind: "report", job: job!.id, reason: "" }} by={by} trigger={<Button variant="ghost" size="link">Report a problem</Button>} title="Report a problem" blanks={[{ name: "reason", label: "What went wrong?" }]} confirm="Stop and report" busyText="Pausing the job…"
        text="This stops the work and keeps your money on hold. A person on our team will read this and decide what is fair, which can include giving some or all of your money back." />
    );
  }
}

function ProposalSheet({ p }: { p: Proposal }) {
  return (
    <section className="sheet" aria-labelledby="proposal-title">
      <h2 id="proposal-title" className="border-b border-rule px-5 py-3 text-xl">Proposal</h2>
      <div className="grid gap-6 p-5">
        <p className="max-w-prose text-lg leading-relaxed">{p.summary}</p>
        <div><h3 className="text-lg">What you&apos;ll get</h3><ul className="mt-2 grid list-disc gap-1.5 pl-5 marker:text-pencil">{p.deliverables.map((d) => <li key={d}>{d}</li>)}</ul></div>
        {p.assumptions.length > 0 && <div><h3 className="text-lg">Worth knowing</h3><ul className="mt-2 grid list-disc gap-1.5 pl-5 marker:text-pencil">{p.assumptions.map((d) => <li key={d}>{d}</li>)}</ul></div>}
        <table className="w-full border-t-2 border-ink">
          <caption className="sr-only">Price</caption>
          <tbody>{p.line_items.map((l) => <tr key={l.label} className="border-b border-hair"><th scope="row" className="py-2.5 text-left font-semibold">{l.label}<span className="block text-sm font-normal text-pencil">{l.detail}</span></th><td className="num py-2.5 text-right align-top">{formatMoney(l.amount)}</td></tr>)}</tbody>
          <tfoot><tr><th scope="row" className="pt-3 text-left text-lg">Total</th><td className="num pt-3 text-right text-lg font-bold">{formatMoney(p.price)}</td></tr></tfoot>
        </table>
        {p.accepted_at && <p className="label">You agreed to this on {formatTime(p.accepted_at)}.</p>}
      </div>
    </section>
  );
}
