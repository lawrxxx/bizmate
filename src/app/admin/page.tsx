import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Stat, Table } from "@/components/table";
import { JOB_STATUS } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import type { Job } from "@/lib/types";
import { formatTime } from "@/lib/utils";
import { requireStaff } from "@/server/auth";
import { must, serviceDb } from "@/server/db";
import { setupStatus } from "@/server/env";

export const metadata: Metadata = { title: "Jobs, staff" };
type Row = Job & { businesses: { name: string } };

export default async function AdminJobs({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireStaff();
  const { show } = await searchParams;
  const all = (await must(serviceDb().from("jobs").select("*, businesses(name)").order("updated_at", { ascending: false }).limit(300))) as Row[];
  const attention = (j: Job) => j.needs_help || j.status === "disputed";
  const open = (j: Job) => !["completed", "refunded", "cancelled", "declined"].includes(j.status);
  const list = show === "attention" ? all.filter(attention) : show === "open" ? all.filter(open) : all;
  const setup = setupStatus();
  const missing = ([["app", "App address and worker secret"], ["payments", "Stellar payments"], ["model", "AI model"]] as const).filter(([k]) => !setup[k]);
  return (
    <>
      <h1 className="text-3xl">Jobs</h1>
      {missing.length > 0 && <p className="sheet sheet-pink mt-4 p-4 font-semibold">Not set up: {missing.map(([, l]) => l).join(", ")}. New jobs can&apos;t be paid for until this is done.</p>}
      <dl className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Need attention" value={all.filter(attention).length} alert={all.some(attention)} />
        <Stat label="In progress" value={all.filter((j) => j.status === "in_progress").length} />
        <Stat label="Waiting for customer" value={all.filter((j) => ["proposed", "awaiting_payment", "review"].includes(j.status)).length} />
        <Stat label="Optional extras" value={<span className="text-base font-semibold">Web search {setup.search ? "on" : "off"}, page check {setup.pageCheck ? "on" : "off"}</span>} />
      </dl>
      <nav className="mt-7 mb-3 flex gap-5" aria-label="Filter">{[["", "All"], ["open", "Open"], ["attention", "Need attention"]].map(([k, l]) => <Link key={k} href={k ? `?show=${k}` : "/admin"} aria-current={(show ?? "") === k ? "page" : undefined} className="py-2 font-semibold text-pen aria-[current]:text-ink aria-[current]:underline">{l}</Link>)}</nav>
      <Table empty="No jobs here." head={["No.", "Job", "Business", "Status", "Price", "Last change"]} right={[4]} rows={list.map((j) => ({ key: j.id, cells: [
        j.number, <Link key="l" className="link font-semibold" href={`/admin/jobs/${j.id}`}>{j.title}</Link>, j.businesses.name,
        <span key="s" className="flex flex-wrap gap-1.5"><Badge tone={JOB_STATUS[j.status].tone}>{JOB_STATUS[j.status].label}</Badge>{j.needs_help && <Badge tone="red">Needs help</Badge>}</span>,
        formatMoney(j.price), formatTime(j.updated_at)] }))} />
    </>
  );
}
