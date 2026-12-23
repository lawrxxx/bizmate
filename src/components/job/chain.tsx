import { ExternalLink } from "lucide-react";
import { AGENT_LABEL, RULE_LABEL, SPEND_STATUS, TX_LABEL, TX_STATE } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { explorerTx } from "@/lib/testnet";
import type { ChainTx, Job, SpendRequest } from "@/lib/types";
import { cn, formatTime } from "@/lib/utils";
import { stellarEnv } from "@/server/env";
import { readJob } from "@/server/stellar/escrow";
import { Address, TestnetLabel } from "../testnet";

const ON_CHAIN: Record<string, string> = {
  AwaitingFunds: "Registered, waiting for payment", Funded: "Funded", Delivered: "Work delivered", Disputed: "Disputed, on hold", Settled: "Settled", Refunded: "Refunded",
};

/** What the escrow contract itself says right now, not what our database thinks. */
export async function EscrowNow({ job }: { job: Job }) {
  if (!stellarEnv.ready()) return <p className="text-pencil">Unavailable. Payments aren&apos;t connected right now.</p>;
  const j = await readJob(job.id).catch(() => undefined);
  if (j === undefined) return <p className="text-pencil">Unavailable. The test network didn&apos;t answer.</p>;
  if (j === null) return <p className="text-pencil">This job isn&apos;t on-chain yet.</p>;
  const held = ["Funded", "Delivered", "Disputed"].includes(j.status) ? j.amount - j.spent : 0n;
  return (
    <dl className="grid gap-1">
      {[["Escrow says", ON_CHAIN[j.status]], ["Holding", formatMoney(held)], ["Agents have spent", `${formatMoney(j.spent).split(" ")[0]} of ${formatMoney(j.spend_limit)}`]].map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3"><dt className="text-pencil">{k}</dt><dd className="num text-right font-semibold">{v}</dd></div>
      ))}
      <div className="flex justify-between gap-3"><dt className="text-pencil">Contract</dt><dd><Address of={stellarEnv.read().ESCROW_CONTRACT_ID} /></dd></div>
    </dl>
  );
}

/** Every transaction for the job in the state it is really in. Only confirmed ones count as done. */
export function Transactions({ txs, children }: { txs: ChainTx[]; children: React.ReactNode }) {
  return (
    <section className="sheet" aria-labelledby="chain-title">
      <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-3"><h2 id="chain-title" className="text-xl">On-chain</h2><TestnetLabel /></div>
      <div className="border-b border-rule px-5 py-4 text-[0.9375rem]">{children}</div>
      <ul className="px-5">
        {txs.map((t) => (
          <li key={t.id} className="border-b border-hair py-3 last:border-0">
            <p className="font-semibold">{TX_LABEL[t.kind]}</p>
            {t.amount > 0 && <p className="num text-[0.9375rem]">{formatMoney(t.amount)}</p>}
            <p className="label num flex justify-between gap-3">
              <span className={cn(t.status === "failed" && "font-semibold text-red")}>{t.status === "confirmed" ? `Confirmed ${formatTime(t.confirmed_at!)}` : TX_STATE[t.status]}</span>
              {t.tx_hash && <a className="link inline-flex items-center gap-1" href={explorerTx(t.tx_hash)} target="_blank" rel="noopener noreferrer">Transaction<ExternalLink aria-hidden className="size-3" /></a>}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What agents asked to buy, and why it was or wasn't allowed. */
export function SpendingChecks({ spends }: { spends: SpendRequest[] }) {
  return (
    <section className="sheet" aria-labelledby="spend-title">
      <h2 id="spend-title" className="border-b border-rule px-5 py-3 text-xl">Agent spending</h2>
      <ul>
        {spends.map((s) => (
          <li key={s.id} className="border-b border-hair px-5 py-4 last:border-0">
            <p className="font-semibold">{AGENT_LABEL[s.agent]} asked for {formatMoney(s.amount)}</p>
            <p className="mt-1 text-[0.9375rem] text-pencil">{s.purpose}</p>
            <p className={cn("mt-2 text-[0.9375rem] font-semibold", ["denied", "needs_review"].includes(s.status) && "text-red")}>{SPEND_STATUS[s.status]}</p>
            {s.cfo_reason && <p className="mt-1 text-[0.9375rem]">{s.decided_by === "cfo" ? "AI CFO" : "Spending rules"}: {s.cfo_reason}</p>}
            <details className="mt-2">
              <summary className="link w-fit text-[0.9375rem]">{s.checks.filter((c) => c.passed).length} of {s.checks.length} rules passed</summary>
              <ul className="mt-2 grid gap-1 text-[0.9375rem]">
                {s.checks.map((c) => <li key={c.rule} className="flex justify-between gap-3"><span>{RULE_LABEL[c.rule] ?? c.detail}</span><span className={cn("font-semibold", c.passed ? "text-green" : "text-red")}>{c.passed ? "Pass" : "Fail"}</span></li>)}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
