import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { JOB_STATUS } from "@/lib/labels";
import { SAMPLE_REQUEST, isSampleJob } from "@/lib/sample";
import { formatMoney } from "@/lib/money";
import type { Job, TaskView } from "@/lib/types";
import { cn, formatDate } from "@/lib/utils";
import { requireBusiness } from "@/server/auth";
import { must, userDb } from "@/server/db";

export const metadata: Metadata = { title: "Your jobs" };
const YOUR_TURN = ["proposed", "awaiting_payment", "review"];
const CLOSED = ["completed", "refunded", "cancelled", "declined"];

export default async function Dashboard() {
  await requireBusiness();
  const db = await userDb();
  const jobs = (await must(db.from("jobs").select("*").order("updated_at", { ascending: false }).limit(100))) as Job[];
  const running = jobs.filter((j) => j.status === "in_progress").map((j) => j.id);
  const tasks = running.length ? ((await must(db.from("tasks").select("job_id,status,title,revision").in("job_id", running).order("position"))) as TaskView[]) : [];

  if (!jobs.length) {
    return (
      <div className="grid items-center gap-10 py-6 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <h1 className="text-4xl">What&apos;s first on your list?</h1>
          <p className="mt-4 max-w-md text-lg text-pencil">Start with the sample job, or describe one in your own words. The coordinator agent writes a proposal with a price in test USDC, usually within a few minutes.</p>
          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3"><Button asChild size="lg"><Link href={`/app/new?request=${encodeURIComponent(SAMPLE_REQUEST)}`}>Start the sample job</Link></Button><Link className="link" href="/demo">See the whole demo, step by step</Link></div>
        </div>
        <ul className="sheet triplicate mr-2.5 border-ink/60">
          {["We need a website that shows what we do and how to reach us", "Find out who our competitors are and how we could stand out", "A logo and colours that don't look homemade", "A month of posts for our Instagram"].map((t) => (
            <li key={t} className="border-b border-hair last:border-0">
              <Link href={`/app/new?request=${encodeURIComponent(t)}`} className="block px-5 py-4 font-semibold hover:bg-pen-wash">{t}</Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const groups = [
    { title: "Your turn", jobs: jobs.filter((j) => YOUR_TURN.includes(j.status)) },
    { title: "With the agents", jobs: jobs.filter((j) => !YOUR_TURN.includes(j.status) && !CLOSED.includes(j.status)) },
    { title: "Finished", jobs: jobs.filter((j) => CLOSED.includes(j.status)) },
  ].filter((g) => g.jobs.length);

  return (
    <>
      <h1 className="text-4xl">Your jobs</h1>
      {groups.map((g) => (
        <section key={g.title} className="mt-9">
          <h2 className="mb-3 text-xl">{g.title}</h2>
          <ul className="grid gap-3">
            {g.jobs.map((j) => {
              const mine = tasks.filter((t) => t.job_id === j.id && t.status !== "cancelled" && t.revision === j.revision);
              const now = mine.find((t) => t.status === "running") ?? mine.find((t) => t.status === "ready");
              return (
                <li key={j.id}>
                  <Link href={`/app/jobs/${j.id}`} className={cn("sheet grid items-center gap-x-6 gap-y-1 px-5 py-4 hover:border-ink sm:grid-cols-[1fr_auto_6rem]", g.title === "Your turn" && "sheet-yellow", j.status === "disputed" && "sheet-pink")}>
                    <span className="min-w-0">
                      <span className="block truncate text-lg font-bold">{j.title}{isSampleJob(j) && <span className="font-normal text-pencil"> (sample job)</span>}</span>
                      <span className={g.title === "Your turn" ? "text-ink/80" : "text-pencil"}>{now ? `Now: ${now.title}` : JOB_STATUS[j.status].next}</span>
                    </span>
                    <Badge tone={g.title === "Your turn" ? "grey" : JOB_STATUS[j.status].tone} className={cn("justify-self-start", g.title === "Your turn" && "border-ink/40 bg-paper text-ink")}>{JOB_STATUS[j.status].label}</Badge>
                    <span className="num sm:text-right"><span className="block font-semibold">{j.price ? formatMoney(j.price) : ""}</span><span className="label">{formatDate(j.created_at)}</span></span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
