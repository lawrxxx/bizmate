import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { BuiltOnStellar, Logo, TestStrip } from "@/components/brand";
import { GuardCheck } from "@/components/guard-check";
import { Address, TestnetLabel } from "@/components/testnet";
import { Button } from "@/components/ui/button";
import { GUARD_JOB } from "@/lib/guard-job";
import { TX_LABEL } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { RECORDED_RUN } from "@/lib/recorded-run";
import { SAMPLE_BUSINESS } from "@/lib/sample";
import { SERVICES, expandServices } from "@/lib/services";
import { explorerTx, shortAddress } from "@/lib/testnet";
import { maybe, serviceDb } from "@/server/db";
import { passkeyEnv, passkeysReady, setupStatus, stellarEnv, supabaseEnv } from "@/server/env";

export const metadata: Metadata = {
  title: "How the demo works",
  description: "Try the whole BizMate workflow on Stellar testnet: passkey account, escrow, AI agents, spending controls and settlement.",
};
const price = formatMoney(expandServices(["website"]).reduce((n, s) => n + SERVICES[s].price, 0n));

const STEPS: { title: string; you: string; behind: string; chain?: boolean }[] = [
  { title: "Create a demo account", you: "Type any name and unlock your device.", behind: "Your passkey becomes the only signer on a new smart account. No email, wallet app or seed phrase.", chain: true },
  { title: "Pick a business", you: `Use the sample business, ${SAMPLE_BUSINESS.name}, or describe your own.`, behind: "Stored in the database for your account only. Nothing about it goes on-chain." },
  { title: "Create a job", you: "Send the sample job as it is.", behind: "The coordinator writes a proposal and splits the job into steps. Prices come from fixed code, not from the AI." },
  { title: "Get test USDC", you: "Press the button on the job page.", behind: "The prototype sends you test USDC from its own testnet account.", chain: true },
  { title: "Fund the escrow", you: `Approve ${price} with your passkey.`, behind: "Your signature covers this job and this amount only. A Soroban contract then holds the payment.", chain: true },
  { title: "Watch the work happen", you: "Leave the job page open, or come back later.", behind: "The research analyst looks into the market, the content strategist writes from that, the graphic designer draws the look, and the web developer builds with all of it." },
  { title: "See an agent ask to spend", you: "Look at Agent spending on the job page.", behind: "The web developer asks to buy a page check. Fixed rules run first, then the AI CFO, then the contract's own limits. Only then is it paid, over x402.", chain: true },
  { title: "Check the work", you: "Open the website and download the files. Ask for changes if you like.", behind: "The contract records that the work was delivered. The files themselves stay off-chain.", chain: true },
  { title: "Accept and settle", you: "Approve once more with your passkey.", behind: "The contract pays out what is left and closes the job. If you report a problem instead, the escrow locks until someone decides.", chain: true },
];

const REAL: [string, string][] = [
  ["Real", "The passkeys, smart accounts, escrow contract, spending rules, agents and files. This is the working app, not a mock-up."],
  ["Testnet only", "Every payment. The transactions are real, but test USDC has no value and can't be cashed out. The app refuses to run on Stellar's public network."],
  ["Sample", `${SAMPLE_BUSINESS.name}, the sample job and the prices. They're made up for the demo.`],
  ["Run by us", "The page check the web developer buys. No outside seller fits yet, so this app sells it to itself through a separate address. The check, the x402 payment and the limits on it are real."],
  ["Not a live service", "BizMate isn't trading and has no paying customers. Disputes are decided by hand, so on the demo they can wait a while. The contracts haven't been audited."],
];

async function canBuy() {
  if (!supabaseEnv.ready()) return false;
  const v = await maybe(serviceDb().from("vendors").select("id").eq("active", true).limit(1).maybeSingle()).catch(() => null);
  return Boolean(v);
}

export default async function Demo() {
  await connection(); // says what is switched on right now, not when it was built
  const setup = setupStatus(), signIn = passkeysReady();
  const now: [string, boolean][] = [["Demo accounts", signIn], ["Testnet payments", setup.payments], ["AI agents", setup.model], ["Agent purchases", setup.payments && setup.pageCheck && (await canBuy())]];
  const stellar = setup.payments ? stellarEnv.read() : null, keys = setup.passkeys ? passkeyEnv.read() : null;
  const contracts: [string, string | undefined][] = [["Escrow contract", stellar?.ESCROW_CONTRACT_ID], ["Account recovery contract", keys?.RECOVERY_CONTRACT_ID], ["Passkey checker (OpenZeppelin)", keys?.WEBAUTHN_VERIFIER_ID], ["Test USDC issuer", stellar?.USDC_ISSUER]];
  return (
    <>
      <TestStrip />
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
        <Logo />
        <Link href="/login" className="inline-flex min-h-11 items-center px-2 font-semibold hover:underline">Sign in</Link>
      </header>
      <main className="mx-auto max-w-6xl px-5">
        <section className="grid items-start gap-10 pt-10 pb-16 lg:grid-cols-[1.4fr_1fr]">
          <div>
            <h1 className="text-[clamp(2.4rem,5vw,3.6rem)] leading-none tracking-[-0.03em]">How the demo works</h1>
            <p className="mt-6 max-w-xl text-xl leading-relaxed">BizMate is a working prototype. An AI team takes on a job for a small business, and a contract on Stellar holds the payment and limits what the team may spend.</p>
            <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
              {signIn ? <Button asChild size="lg"><Link href="/signup">Start the demo</Link></Button> : <Button asChild size="lg"><a href="#run">See a recorded run</a></Button>}
              <p className="text-pencil">{signIn ? "You need a browser with passkeys. Nothing to install or pay for." : "Sign-in isn't switched on for this copy yet."}</p>
            </div>
          </div>
          <section className="sheet" aria-labelledby="now-title">
            <h2 id="now-title" className="border-b border-rule px-5 py-3 text-lg">On this copy right now</h2>
            <dl className="px-5">{now.map(([k, on]) => <div key={k} className="flex justify-between gap-4 border-b border-hair py-2.5 last:border-0"><dt>{k}</dt><dd className={on ? "font-semibold text-green" : "font-semibold text-pencil"}>{on ? "On" : "Unavailable"}</dd></div>)}</dl>
          </section>
        </section>

        <section aria-labelledby="steps-title" className="pb-20">
          <h2 id="steps-title" className="text-4xl">The whole workflow</h2>
          <ol className="mt-8 border-t-2 border-ink">
            {STEPS.map((s, i) => (
              <li key={s.title} className="grid grid-cols-[2rem_1fr] gap-x-4 gap-y-1 border-b border-rule py-5 md:grid-cols-[2rem_16rem_1fr_8.5rem] md:gap-x-6">
                <span aria-hidden className="num text-xl font-bold text-pencil">{i + 1}</span>
                <h3 className="text-xl">{s.title}</h3>
                <div className="col-start-2 md:col-start-auto"><p className="font-semibold">{s.you}</p><p className="mt-1 max-w-prose text-pencil">{s.behind}</p></div>
                <p className="col-start-2 mt-1 md:col-start-auto md:mt-0 md:text-right">{s.chain ? <TestnetLabel /> : <span className="label">Off-chain</span>}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="limits" aria-labelledby="limits-title" className="grid gap-10 pb-20 lg:grid-cols-[18rem_1fr]">
          <div>
            <h2 id="limits-title" className="text-4xl">Try to overspend</h2>
            <p className="mt-4 text-pencil">The AI can&apos;t break the spending rules, and neither can our own backend. Ask the contract for something as if you held the backend&apos;s key.</p>
            <p className="mt-3 text-pencil">This is a real funded job on testnet: 15.00 paid in, up to 1.50 of it for agents, and 1.25 of that already spent. Each try is a simulation against the contract, so nothing moves.</p>
          </div>
          <div className="sheet self-start border-ink/60">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/60 px-5 py-3"><h3 className="text-lg">Escrow <Address of={GUARD_JOB.contract} className="font-semibold" /></h3><TestnetLabel /></div>
            <GuardCheck />
          </div>
        </section>

        <section id="run" aria-labelledby="run-title" className="grid gap-10 pb-20 lg:grid-cols-[18rem_1fr]">
          <div>
            <h2 id="run-title" className="text-4xl">A recorded run</h2>
            <p className="mt-4 text-pencil">One sample website job, run from start to finish on public Stellar testnet on {RECORDED_RUN.date}. Each row is a confirmed transaction you can look up.</p>
            <p className="mt-3 text-pencil">It was driven by our automated browser test, with scripted answers standing in for the AI model, on a separate test copy of the escrow contract.</p>
            <p className="mt-3 text-pencil">Stellar resets testnet now and then. After a reset these links stop working.</p>
          </div>
          <div className="sheet triplicate mr-2.5 border-ink/60 self-start">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/60 px-5 py-3"><h3 className="text-lg">Escrow <Address of={RECORDED_RUN.contract} className="font-semibold" /></h3><TestnetLabel /></div>
            <ol className="px-5">
              {RECORDED_RUN.txs.map((t) => (
                <li key={t.hash} className="grid grid-cols-[1fr_auto] gap-x-4 border-b border-hair py-3 last:border-0 sm:grid-cols-[1fr_9rem_8.5rem]">
                  <span className="font-semibold">{TX_LABEL[t.kind]}</span>
                  <span className="num text-right">{t.amount ? formatMoney(t.amount) : ""}</span>
                  <a className="link num text-[0.9375rem] sm:text-right" href={explorerTx(t.hash)} target="_blank" rel="noopener noreferrer"><span className="sr-only">Transaction </span>{shortAddress(t.hash)}</a>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>

      <section className="border-y border-rule bg-paper">
        <div className="mx-auto max-w-6xl gap-16 px-5 py-20 lg:grid lg:grid-cols-[18rem_1fr]">
          <h2 className="text-4xl">What&apos;s real and what isn&apos;t</h2>
          <dl className="mt-8 lg:mt-1">{REAL.map(([k, v]) => <div key={k} className="grid gap-x-6 gap-y-1 border-t border-rule py-5 sm:grid-cols-[11rem_1fr]"><dt className="text-lg font-bold">{k}</dt><dd className="max-w-prose">{v}</dd></div>)}</dl>
        </div>
      </section>

      <section className="mx-auto max-w-6xl gap-16 px-5 py-20 lg:grid lg:grid-cols-[18rem_1fr]">
        <h2 className="text-4xl">Look it up on-chain</h2>
        <dl className="mt-8 lg:mt-1">
          <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-t border-rule py-4"><dt>Network</dt><dd><TestnetLabel /></dd></div>
          {contracts.map(([k, a]) => <div key={k} className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-t border-rule py-4"><dt>{k}</dt><dd>{a ? <Address of={a} /> : <span className="text-pencil">Not set up on this copy yet</span>}</dd></div>)}
        </dl>
      </section>

      <footer className="border-t border-rule bg-paper"><div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-5 py-8"><div><Logo /><BuiltOnStellar className="mt-1" /></div><Link className="link" href="/">Back to the front page</Link></div></footer>
    </>
  );
}
