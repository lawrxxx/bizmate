import Link from "next/link";
import { BuiltOnStellar, Logo } from "@/components/brand";
import { TestnetLabel } from "@/components/testnet";
import { Button } from "@/components/ui/button";
import { AGENT_LABEL } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { MAX_REVISIONS, SERVICES, SERVICE_IDS, expandServices } from "@/lib/services";

const websiteTotal = expandServices(["website"]).reduce((n, s) => n + SERVICES[s].price, 0n);

/** The customer deals with one company. This only explains who does what behind it. */
const TEAM = [
  ["Coordinator", "Turns your request into a proposal, sets the order of work, and checks what comes back."],
  [AGENT_LABEL.research_analyst, "Looks into your market, competitors and customers, and lists every source."],
  [AGENT_LABEL.content_strategist, "Writes your words, starting from the research."],
  [AGENT_LABEL.graphic_designer, "Draws the logo, colours and illustrations to fit your business."],
  [AGENT_LABEL.web_developer, "Builds the website from those words and that design, then tests it."],
  ["AI CFO", "Reviews every purchase the others ask for. It never holds the money."],
] as const;

/** Said by invited testers after finishing a job on the live site. Their own words, used without their names. */
const TESTERS = [
  ["It was seamless and I loved my results.", "Asked for a website"],
  ["I liked what it made for me, I will be using it.", "Asked for a Facebook content plan"],
] as const;

export default function Home() {
  return (
    <>
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
        <Logo />
        <nav className="flex items-center gap-1 sm:gap-5" aria-label="Main">
          <a href="#how" className="hidden min-h-11 items-center px-2 font-semibold hover:underline sm:inline-flex">How it works</a>
          <a href="#escrow" className="hidden min-h-11 items-center px-2 font-semibold hover:underline sm:inline-flex">Escrow</a>
          <Link href="/login" className="inline-flex min-h-11 items-center px-2 font-semibold hover:underline">Sign in</Link>
          <Button asChild size="sm" className="min-h-11"><Link href="/signup">Get started</Link></Button>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-start gap-12 px-5 pt-10 pb-20 lg:grid-cols-[1fr_1.05fr] lg:pt-20">
          <div className="lg:pt-6">
            <h1 className="text-[clamp(2.6rem,6.2vw,4.6rem)] leading-[0.98] tracking-[-0.035em]">Everything for your business, built by an AI team.</h1>
            <p className="mt-6 max-w-md text-xl leading-relaxed">
              Tell us what you need. AI agents research your market, write the words, design your logo and build your website. Your payment is held safely in escrow until you accept the work.
            </p>
            <p className="mt-4 max-w-md text-pencil">Only need a logo, some writing or market research? Ask for just that.</p>
          </div>
          <form action="/signup" className="sheet triplicate mr-2.5 border-ink/60">
            <h2 className="border-b border-ink/60 px-5 py-3 text-lg">New job</h2>
            <div className="p-5">
              <label htmlFor="request" className="font-semibold">What do you need done?</label>
              <textarea id="request" name="request" rows={6} maxLength={1500} required minLength={20}
                placeholder="We're opening a restaurant and need a website with our story, the food we cook and how to find us."
                className="mt-2 w-full resize-y rounded-sheet border border-ink/45 bg-paper px-3 py-2.5 text-lg leading-relaxed placeholder:text-pencil/80" />
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
                <Button type="submit" size="lg">Get a proposal</Button>
                <p className="text-pencil">Nothing to pay until you agree a price.</p>
              </div>
            </div>
          </form>
        </section>

        <section aria-labelledby="testers" className="border-t border-rule bg-paper">
          <div className="mx-auto max-w-6xl gap-16 px-5 py-14 lg:grid lg:grid-cols-[18rem_1fr]">
            <h2 id="testers" className="text-2xl">From people who tested it</h2>
            <div className="mt-6 grid gap-8 sm:grid-cols-2 lg:mt-0">
              {TESTERS.map(([words, job]) => (
                <figure key={job}>
                  <blockquote className="text-xl leading-relaxed font-semibold">&ldquo;{words}&rdquo;</blockquote>
                  <figcaption className="mt-2 text-pencil">{job}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        <section id="why" className="border-t border-rule">
          <div className="mx-auto max-w-6xl gap-16 px-5 py-20 lg:grid lg:grid-cols-[18rem_1fr]">
            <h2 className="text-4xl">A website is never just a website</h2>
            <div className="mt-6 grid max-w-2xl gap-5 text-lg leading-relaxed lg:mt-1">
              <p>Someone has to look at the market, write the words, draw the logo and build the pages. A small business owner either hires each of those people and keeps them in step, or does it all after closing time.</p>
              <p>AI tools make each piece quicker, but the owner is still the project manager, carrying everything from one tool to the next.</p>
              <p><strong>BizMate takes the whole job.</strong> There&apos;s one request, one price and one place to look, and BizMate isn&apos;t paid until the owner says it&apos;s right.</p>
            </div>
          </div>
        </section>

        <section id="prices" className="border-y border-rule bg-paper">
          <div className="mx-auto max-w-6xl gap-16 px-5 py-20 lg:grid lg:grid-cols-[18rem_1fr]">
            <div>
              <h2 className="text-4xl">What you can hand over</h2>
              <p className="mt-4 text-pencil">Fixed prices in test USDC. You see the total before any work starts.</p>
            </div>
            <div className="mt-10 lg:mt-1">
              <ul className="border-t-2 border-ink">
                {SERVICE_IDS.map((s) => (
                  <li key={s} className="grid grid-cols-[1fr_auto] gap-x-6 border-b border-rule py-5 sm:grid-cols-[13rem_1fr_auto]">
                    <h3 className="text-xl">{SERVICES[s].label}</h3>
                    <p className="order-3 col-span-2 mt-1 text-pencil sm:order-none sm:col-span-1 sm:mt-0">{SERVICES[s].short}. {SERVICES[s].detail}.</p>
                    <p className="num text-xl font-semibold">{formatMoney(SERVICES[s].price)}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-5">A website needs research, words and a look before it can be built, so those are included. A full website job comes to <strong className="num">{formatMoney(websiteTotal)}</strong>.</p>
            </div>
          </div>
        </section>

        <section id="how" className="mx-auto max-w-6xl px-5 py-20">
          <h2 className="max-w-xl text-4xl">You always know where your job stands</h2>
          <div className="mt-10 grid gap-10 lg:grid-cols-[1.25fr_1fr]">
            <figure className="sheet mr-2.5 border-ink/60 triplicate">
              <figcaption className="border-b border-ink/60 px-5 py-3 text-lg font-bold">What happens in a website job</figcaption>
              <ol className="px-5">
                {([["Research your market", AGENT_LABEL.research_analyst], ["Write the words", AGENT_LABEL.content_strategist], ["Design the look", AGENT_LABEL.graphic_designer], ["Build the website", AGENT_LABEL.web_developer], ["Check everything and hand it over", AGENT_LABEL.coordinator]] as const).map(([t, who], i) => (
                  <li key={t} className="flex flex-wrap items-center gap-x-4 border-b border-hair py-3.5 last:border-0">
                    <span className="num grid size-7 shrink-0 place-items-center rounded-full border border-ink/60 text-sm font-bold">{i + 1}</span>
                    <span className="flex-1 font-semibold">{t}</span><span className="text-pencil">{who}</span>
                  </li>
                ))}
              </ol>
            </figure>
            <ol className="grid content-start gap-7">
              {[["Tell us what you need", "A few sentences is plenty."], ["Read the proposal", "What you'll get, the price in test USDC, and anything assumed."],
                ["Follow the work", "Each step, payment and spending decision shows up on one page."],
                ["Check it before the escrow pays out", `Accept it, or ask for changes. Every job includes ${MAX_REVISIONS} rounds.`]].map(([t, d]) => (
                <li key={t}><h3 className="text-xl">{t}</h3><p className="mt-1 text-pencil">{d}</p></li>
              ))}
            </ol>
          </div>
        </section>

        <section id="team" className="border-t border-rule bg-paper">
          <div className="mx-auto max-w-6xl gap-16 px-5 py-20 lg:grid lg:grid-cols-[18rem_1fr]">
            <div><h2 className="text-4xl">Who&apos;s on the job</h2><p className="mt-4 text-pencil">You deal with BizMate, not with each of them. They are AI agents, and they work from each other&apos;s results.</p></div>
            <dl className="mt-10 border-t-2 border-ink lg:mt-1">
              {TEAM.map(([who, what]) => <div key={who} className="grid gap-x-6 gap-y-1 border-b border-rule py-4 sm:grid-cols-[13rem_1fr]"><dt className="text-xl font-bold">{who}</dt><dd className="text-pencil">{what}</dd></div>)}
            </dl>
          </div>
        </section>

        <section id="escrow" className="bg-yellow">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 lg:grid-cols-[1fr_1.4fr]">
            <div><h2 className="text-4xl">Payment waits until you say so</h2><TestnetLabel className="mt-4" /></div>
            <div className="grid gap-5 text-lg leading-relaxed">
              <p>When you pay for a job, the test USDC goes into a Soroban escrow contract, set aside for that job alone. You sign for it with your passkey, and it&apos;s released when you accept the work.</p>
              <p>If something isn&apos;t right, report it. The escrow stays locked until a person has decided how to split it.</p>
              <p>Agents can ask to buy a small service over x402. Today that&apos;s a check of the finished page, which BizMate runs itself. The AI CFO reviews each request, but the escrow contract has the last word: at most a tenth of the price, and only to accounts on its list.</p>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl gap-16 px-5 py-20 lg:grid lg:grid-cols-[18rem_1fr]">
          <h2 className="text-4xl">Good to know</h2>
          <dl className="mt-8 grid gap-8 lg:mt-1">
            {[["Is there a person involved?", "AI agents, following a fixed process with checks at each step. Problems and disputes go to a person."],
              ["What do I get at the end?", "Real files: documents you can open in Word, logos and graphics, and a website you can open and keep."],
              ["What can't the agents do?", "Online shops, booking systems and hosting. If you ask for one, the proposal says so before you pay."],
              ["Do I pay with real money?", "No. BizMate is a prototype and runs only on Stellar testnet. Your payments are real transactions there, made in test USDC, which has no cash value."]].map(([q, a]) => (
              <div key={q} className="border-t border-rule pt-5"><dt className="text-xl font-bold">{q}</dt><dd className="mt-2 max-w-2xl text-pencil">{a}</dd></div>
            ))}
          </dl>
        </section>
      </main>

      <footer className="border-t border-rule bg-paper">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-5 py-8">
          <div><Logo /><BuiltOnStellar className="mt-1" /></div>
          <Button asChild variant="outline"><Link href="/signup">Get started</Link></Button>
        </div>
      </footer>
    </>
  );
}
