import Link from "next/link";
import { BuiltOnStellar, Logo, TestStrip } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { MAX_REVISIONS, SERVICES, SERVICE_IDS, expandServices } from "@/lib/services";

const websiteTotal = expandServices(["website"]).reduce((n, s) => n + SERVICES[s].price, 0n);

export default function Home() {
  return (
    <>
      <TestStrip />
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
        <Logo />
        <nav className="flex items-center gap-1 sm:gap-5" aria-label="Main">
          <a href="#prices" className="hidden min-h-11 items-center px-2 font-semibold hover:underline sm:inline-flex">Prices</a>
          <a href="#money" className="hidden min-h-11 items-center px-2 font-semibold hover:underline sm:inline-flex">Your money</a>
          <Link href="/login" className="inline-flex min-h-11 items-center px-2 font-semibold hover:underline">Sign in</Link>
          <Button asChild size="sm" className="min-h-11"><Link href="/signup">Start a job</Link></Button>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-start gap-12 px-5 pt-10 pb-20 lg:grid-cols-[1fr_1.05fr] lg:pt-20">
          <div className="lg:pt-6">
            <h1 className="text-[clamp(2.6rem,6.2vw,4.6rem)] leading-[0.98] tracking-[-0.035em]">Hand over your to-do list.</h1>
            <p className="mt-6 max-w-md text-xl leading-relaxed">
              Websites, logos, writing and research for small businesses. You say what you need, we do the work, and we only get paid when you&apos;re happy with it.
            </p>
          </div>
          <form action="/signup" className="sheet triplicate mr-2.5 border-ink/60">
            <div className="flex items-baseline justify-between border-b border-ink/60 px-5 py-3">
              <h2 className="text-lg">New job</h2><span className="label">No sign-up needed to write it down</span>
            </div>
            <div className="p-5">
              <label htmlFor="request" className="font-semibold">What do you need done?</label>
              <textarea id="request" name="request" rows={6} maxLength={1500} required minLength={20}
                placeholder="We run a small bakery and need a website with our story, what we bake and how to find us."
                className="mt-2 w-full resize-y rounded-sheet border border-ink/45 bg-paper px-3 py-2.5 text-lg leading-relaxed placeholder:text-pencil/80" />
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
                <Button type="submit" size="lg">Get a proposal</Button>
                <p className="text-pencil">Free. You see the price before you decide.</p>
              </div>
            </div>
          </form>
        </section>

        <section id="prices" className="border-y border-rule bg-paper">
          <div className="mx-auto max-w-6xl gap-16 px-5 py-20 lg:grid lg:grid-cols-[18rem_1fr]">
            <div>
              <h2 className="text-4xl">What we do and what it costs</h2>
              <p className="mt-4 text-pencil">One price per job. These are test prices, paid with test money.</p>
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

        <section className="mx-auto max-w-6xl px-5 py-20">
          <h2 className="max-w-xl text-4xl">You always know where your job stands</h2>
          <div className="mt-10 grid gap-10 lg:grid-cols-[1.25fr_1fr]">
            <figure className="sheet mr-2.5 border-ink/60 triplicate">
              <figcaption className="flex items-baseline justify-between border-b border-ink/60 px-5 py-3"><span className="text-lg font-bold">Website for a bakery</span><span className="label">Example</span></figcaption>
              <ol className="px-5">
                {([["Research your market", "Done"], ["Write the words", "Done"], ["Design the look", "Working on it"], ["Build the website", "Up next"], ["Check everything and hand it over", "Up next"]] as const).map(([t, s], i) => (
                  <li key={t} className="flex items-center gap-4 border-b border-hair py-3.5 last:border-0">
                    <span className={`num grid size-7 shrink-0 place-items-center rounded-full border text-sm font-bold ${s === "Done" ? "border-green bg-green text-white" : s === "Working on it" ? "border-pen text-pen" : "border-rule text-pencil"}`}>{i + 1}</span>
                    <span className="flex-1 font-semibold">{t}</span><span className={s === "Working on it" ? "font-semibold text-pen" : "text-pencil"}>{s}</span>
                  </li>
                ))}
              </ol>
            </figure>
            <ol className="grid content-start gap-7">
              {[["Tell us what you need", "A few sentences is plenty."], ["Read the proposal", "What you'll get, what it costs, and anything we're assuming."],
                ["Follow the work", "Each step shows up on one page as it happens."],
                ["Check it before we're paid", `Accept it, or ask for changes. Every job includes ${MAX_REVISIONS} rounds.`]].map(([t, d]) => (
                <li key={t}><h3 className="text-xl">{t}</h3><p className="mt-1 text-pencil">{d}</p></li>
              ))}
            </ol>
          </div>
        </section>

        <section id="money" className="bg-yellow">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 lg:grid-cols-[1fr_1.4fr]">
            <h2 className="text-4xl">Your money waits until you say so</h2>
            <div className="grid gap-5 text-lg leading-relaxed">
              <p>When you pay for a job, the money goes into a locked account set aside for that job alone. We can&apos;t take it out as our fee until you accept the work.</p>
              <p>If something isn&apos;t right, report it. The money stays locked until a person on our team has looked at it and decided what is fair.</p>
              <p>Now and then a job needs a small outside service, like an independent check of a finished page. That can use at most a tenth of the price, and you&apos;ll see it listed on your job.</p>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl gap-16 px-5 py-20 lg:grid lg:grid-cols-[18rem_1fr]">
          <h2 className="text-4xl">Good to know</h2>
          <dl className="mt-8 grid gap-8 lg:mt-1">
            {[["Who does the work?", "Our research, writing, design and web work is done by AI, following a fixed process with checks at each step. People step in when there's a problem or a dispute."],
              ["What do I get at the end?", "Real files you own: documents you can open in Word, logos and graphics, and a website you can put online with any host."],
              ["What don't you do?", "Online shops, booking systems and hosting aren't part of what we offer. If you ask for something we can't do, we'll tell you before you pay."],
              ["Is this real money?", "No. This version uses test money that has no value. It works the same way the real thing would."]].map(([q, a]) => (
              <div key={q} className="border-t border-rule pt-5"><dt className="text-xl font-bold">{q}</dt><dd className="mt-2 max-w-2xl text-pencil">{a}</dd></div>
            ))}
          </dl>
        </section>
      </main>

      <footer className="border-t border-rule bg-paper">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-5 py-8">
          <div><Logo /><BuiltOnStellar className="mt-1" /></div>
          <Button asChild variant="outline"><Link href="/signup">Start a job</Link></Button>
        </div>
      </footer>
    </>
  );
}
