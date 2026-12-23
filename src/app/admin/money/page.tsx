import type { Metadata } from "next";
import Link from "next/link";
import { retryPayment, saveVendor, toggleVendor } from "@/app/actions/admin";
import { ActionForm, SubmitButton, TextField } from "@/components/action-form";
import { Stat, Table } from "@/components/table";
import { AGENT_LABEL } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import type { ChainTx, SpendRequest, Vendor } from "@/lib/types";
import { formatTime } from "@/lib/utils";
import { requireStaff } from "@/server/auth";
import { must, serviceDb } from "@/server/db";
import { stellarEnv, x402Env } from "@/server/env";
import { ledgerFor } from "@/server/jobs";
import { explorerTx } from "@/lib/testnet";
import { spender } from "@/server/stellar/config";
import { usdcBalance } from "@/server/stellar/wallets";

export const metadata: Metadata = { title: "Money, staff" };
export const maxDuration = 90;

export default async function Money() {
  const { role } = await requireStaff();
  const db = serviceDb();
  const ready = stellarEnv.ready();
  const [totals, txs, spends, vendors, escrow, spending] = await Promise.all([
    ledgerFor({}),
    must(db.from("chain_transactions").select("*").order("created_at", { ascending: false }).limit(100)) as Promise<ChainTx[]>,
    must(db.from("spend_requests").select("*").order("created_at", { ascending: false }).limit(50)) as Promise<SpendRequest[]>,
    must(db.from("vendors").select("*").order("created_at")) as Promise<Vendor[]>,
    ready ? usdcBalance(stellarEnv.read().ESCROW_CONTRACT_ID).catch(() => null) : null,
    ready ? usdcBalance(spender().publicKey()).catch(() => null) : null,
  ]);
  const booksEscrow = totals.escrow ?? 0n, booksSpending = totals.agent_spending ?? 0n;
  const show = (n: bigint | null) => (n === null ? "Couldn't check" : formatMoney(n));
  const seller = x402Env.ready() ? x402Env.read() : null;
  return (
    <div className="grid gap-9">
      <div><h1 className="text-3xl">Money</h1><p className="mt-1 text-pencil">Test USDC on Stellar testnet, with no real value. The books and the network should always agree.</p></div>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="In escrow, by our books" value={formatMoney(booksEscrow)} /><Stat label="In escrow, on the network" value={show(escrow)} alert={escrow !== null && escrow !== booksEscrow} />
        <Stat label="Out with agents, by our books" value={formatMoney(booksSpending)} /><Stat label="Spending account, on the network" value={show(spending)} alert={spending !== null && spending !== booksSpending} />
        <Stat label="Released to treasury" value={formatMoney(totals.treasury ?? 0n)} /><Stat label="Paid to outside services" value={formatMoney(totals.vendor ?? 0n)} />
        <Stat label="Payments on their way" value={txs.filter((t) => ["queued", "submitted"].includes(t.status)).length} /><Stat label="Failed payments" value={txs.filter((t) => t.status === "failed").length} alert={txs.some((t) => t.status === "failed")} />
      </dl>
      <section><h2 className="mb-3 text-xl">Spending requests</h2><Table empty="No agent has asked to buy anything yet." right={[2]} head={["When", "Agent", "Amount", "Status", "Decided by", "CFO's note", "Failed rules", "Job"]} rows={spends.map((s) => ({ key: s.id, cells: [formatTime(s.created_at), AGENT_LABEL[s.agent], formatMoney(s.amount), s.status, s.decided_by, <span key="n" className="block max-w-xs">{s.cfo_reason}</span>, s.checks.filter((c) => !c.passed).map((c) => c.rule).join(", ") || "None", <Link key="j" className="link" href={`/admin/jobs/${s.job_id}`}>Open job</Link>] }))} /></section>
      <section><h2 className="mb-3 text-xl">Approved outside services</h2>
        <Table empty="None yet. Agents can't buy anything until a service is added here." right={[2]} head={["Service", "Pays to", "Highest price", "Status", ""]} rows={vendors.map((v) => ({ key: v.id, cells: [<span key="n"><strong>{v.name}</strong><span className="block text-sm break-all text-pencil">{v.url}</span></span>, <code key="p" className="text-xs">{v.pay_to.slice(0, 8)}…{v.pay_to.slice(-6)}</code>, formatMoney(v.max_price), v.active ? "On" : "Off",
          role === "admin" && <ActionForm key="t" action={toggleVendor} hidden={{ vendor: v.id, active: String(!v.active) }}><SubmitButton size="sm" variant="outline">{v.active ? "Switch off" : "Switch on"}</SubmitButton></ActionForm>] }))} />
        {role === "admin" && <details className="mt-4" open={!vendors.length}><summary className="link py-2 font-semibold">Add a page check service</summary>
          <ActionForm action={saveVendor} className="sheet mt-2 grid max-w-2xl gap-4 p-5"><TextField name="name" label="Name" defaultValue={seller ? "Page check" : ""} required />
            <TextField name="url" label="Address" hint="Must answer with an x402 price in test USDC on Stellar." defaultValue={seller ? `${process.env.APP_URL}/api/x402/page-check` : ""} required />
            <TextField name="pay_to" label="Stellar address it gets paid at" defaultValue={seller?.X402_SELLER_ADDRESS} required />
            <TextField name="max_price" label="Highest price we accept (USDC)" defaultValue="0.10" inputMode="decimal" required /><SubmitButton className="justify-self-start">Add service</SubmitButton></ActionForm></details>}
      </section>
      <section><h2 className="mb-3 text-xl">Latest payments</h2><Table empty="No payments yet." right={[2]} head={["When", "What", "Amount", "Status", "Transaction", "Error", ""]} rows={txs.map((t) => ({ key: t.id, cells: [formatTime(t.created_at), t.kind, formatMoney(t.amount), t.status, t.tx_hash && <a key="h" className="link" href={explorerTx(t.tx_hash)} target="_blank" rel="noopener noreferrer">{t.tx_hash.slice(0, 10)}…</a>, t.error,
        role !== "support" && t.status === "failed" && <ActionForm key="r" action={retryPayment} hidden={{ tx: t.id }}><SubmitButton size="sm" variant="outline">Try again</SubmitButton></ActionForm>] }))} /></section>
    </div>
  );
}
