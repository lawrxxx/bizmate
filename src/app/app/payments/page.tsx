import type { Metadata } from "next";
import Link from "next/link";
import { topUp } from "@/app/actions/jobs";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Address, Amount, TestnetLabel } from "@/components/testnet";
import { TX_LABEL, TX_STATE } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import type { ChainTx, Job } from "@/lib/types";
import { cn, formatTime } from "@/lib/utils";
import { Approve } from "@/components/passkey/approve";
import { Button } from "@/components/ui/button";
import { requireBusiness } from "@/server/auth";
import { must, userDb } from "@/server/db";
import { stellarEnv } from "@/server/env";
import { TOP_UP } from "@/server/jobs";
import { explorerTx } from "@/lib/testnet";
import { testFloat } from "@/server/stellar/config";
import { activeKeys } from "@/server/passkeys/keys";
import { earlierBalance, payerFor, usdcBalance } from "@/server/stellar/wallets";

export const metadata: Metadata = { title: "Payments" };
export const maxDuration = 90;

export default async function Payments() {
  const { user, business } = await requireBusiness();
  const db = await userDb();
  const [txs, jobs, entries] = await Promise.all([
    must(db.from("chain_transactions").select("id,kind,job_id,amount,status,tx_hash,created_at").gt("amount", 0).order("created_at", { ascending: false }).limit(200)) as unknown as Promise<ChainTx[]>,
    must(db.from("jobs").select("id,title")) as unknown as Promise<Job[]>,
    must(db.from("ledger_entries").select("amount").eq("account", "escrow")) as Promise<{ amount: number }[]>,
  ]);
  const held = entries.reduce((n, e) => n + BigInt(e.amount), 0n);
  const wallet = stellarEnv.ready() ? await payerFor(business.id, user.id).catch(() => null) : null;
  const balance = wallet ? await usdcBalance(wallet.address).catch(() => null) : null;
  const earlier = wallet?.smart ? await earlierBalance(business.id).catch(() => null) : null;
  const hasKey = earlier ? (await activeKeys(user.id)).length > 0 : false;
  const title = new Map(jobs.map((j) => [j.id, j.title]));
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><h1 className="text-4xl">Payments</h1><TestnetLabel /></div>
      <p className="mt-2 max-w-prose text-pencil">Every payment here is a real transaction on Stellar&apos;s test network. Test USDC can&apos;t be bought, sold or cashed out.</p>
      <div className="mt-7 grid items-start gap-5 lg:grid-cols-[1fr_1.2fr]">
        <div className="sheet"><dl className="grid divide-y divide-rule sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          {[["Your balance", balance], ["In escrow for jobs", held]].map(([k, v]) => (
            <div key={k as string} className="p-5"><dt className="text-pencil">{k as string}</dt><dd className="num mt-1 text-3xl font-bold">{v === null ? "Not available" : <Amount value={formatMoney(v as bigint)} />}</dd></div>
          ))}
        </dl>
          {wallet && <p className="border-t border-rule px-5 py-3 text-[0.9375rem]">{wallet.smart ? "Your smart account" : "Your account"}: {wallet.ready ? <Address of={wallet.address} /> : "opens on testnet with your first payment"}{wallet.smart && wallet.ready && <span className="block text-pencil">Only your passkeys can sign for it.</span>}</p>}</div>
        <section className="sheet p-5">
          <h2 className="text-xl">Add test USDC</h2>
          {!wallet ? <p className="mt-2 text-pencil">Payments are unavailable. Stellar isn&apos;t set up on this copy, or the test network didn&apos;t answer.</p> : (
            <>
              {testFloat() && <ActionForm action={topUp} className="mt-3 grid justify-items-start gap-2"><SubmitButton busy="Adding…">Add {formatMoney(TOP_UP)}</SubmitButton></ActionForm>}
              <details className={testFloat() ? "mt-4" : "mt-3"} open={!testFloat()}>
                <summary className="link font-semibold">Use Circle&apos;s public testnet faucet</summary>
                <ol className="mt-3 grid list-decimal gap-2 pl-5">
                  <li>Open <a className="link" href="https://faucet.circle.com" target="_blank" rel="noopener noreferrer">faucet.circle.com</a> and choose USDC and Stellar Testnet.</li>
                  <li>Paste this as the address: <code className="mt-1 block rounded-sheet bg-desk p-2.5 text-sm break-all select-all">{wallet.address}</code></li>
                  <li>Come back here and refresh.</li>
                </ol>
              </details>
            </>
          )}
        </section>
      </div>
      {earlier && hasKey && (
        <section className="sheet sheet-yellow mt-5 flex flex-wrap items-center justify-between gap-4 p-5">
          <p className="max-w-xl"><strong className="num">{formatMoney(earlier.amount)}</strong> is still in the balance you had before your passkey. Move it over to use it for new jobs.</p>
          <Approve ask={{ kind: "move" }} by="passkey" trigger={<Button>Move it over</Button>} title="Move your earlier balance" text="It goes into the balance your passkey protects. It stays yours."
            rows={[["Amount", formatMoney(earlier.amount)]]} confirm={`Move ${formatMoney(earlier.amount)}`} busyText="Moving it…" />
        </section>
      )}
      <h2 className="mt-10 mb-3 text-xl">History</h2>
      {txs.length === 0 ? <p className="sheet p-6 text-pencil">Nothing yet. Transactions show up here as soon as you add test USDC or pay for a job.</p> : (
        <div className="sheet overflow-x-auto">
          <table className="block w-full text-left md:table">
            <thead className="hidden border-b md:table-header-group border-rule text-pencil"><tr>{["When", "What", "Job", "Status", "Amount"].map((h, i) => <th key={h} scope="col" className={cn("px-5 py-3 font-semibold", i === 4 && "text-right")}>{h}</th>)}</tr></thead>
            <tbody className="block md:table-row-group">
              {txs.map((t) => (
                <tr key={t.id} className="grid grid-cols-[1fr_auto] gap-x-4 border-b border-hair px-5 py-3 last:border-0 md:table-row">
                  <td className="num order-3 text-pencil md:px-5 md:py-3 md:whitespace-nowrap md:text-ink">{formatTime(t.created_at)}</td><td className="order-1 font-semibold md:px-5 md:py-3">{TX_LABEL[t.kind]}</td>
                  <td className={cn("order-5 col-span-2 md:px-5 md:py-3", !t.job_id && "hidden md:table-cell")}>{t.job_id ? <Link className="link" href={`/app/jobs/${t.job_id}`}>{title.get(t.job_id)}</Link> : "–"}</td>
                  <td className={cn("order-4 text-right md:px-5 md:py-3 md:text-left", t.status === "failed" && "font-semibold text-red")}>{TX_STATE[t.status]}{t.tx_hash && <>, <a className="link" href={explorerTx(t.tx_hash)} target="_blank" rel="noopener noreferrer">view<span className="sr-only"> on the testnet explorer</span></a></>}</td>
                  <td className="num order-2 text-right font-semibold md:px-5 md:py-3">{formatMoney(t.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
