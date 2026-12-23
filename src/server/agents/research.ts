import "server-only";
import { z } from "zod";
import { nearbyBusinesses, gather, readPage, webSearch, wikipedia, type Evidence } from "../tools/research";
import { toDocx, type Block } from "../tools/documents";
import { type JobContext, customerBlock, latestOutput, saveDeliverable, say, slug } from "./context";
import { askJson } from "./llm";
import type { Task } from "@/lib/types";

const Plan = z.object({
  web_queries: z.array(z.string().min(3).max(120)).min(1).max(5),
  background_topics: z.array(z.string().min(3).max(80)).max(3)
    .describe("Titles of encyclopedia articles about this trade or its customers, like \"Coffeehouse\" or \"Web design\". Not questions or search phrases."),
  osm_tag: z.string().max(60).describe('OpenStreetMap tag for this type of business, like "shop=bakery" or "amenity=cafe". Empty if none fits.'),
  place: z.string().max(120).describe("Town or city to look in, empty if unknown"),
});

const Point = z.object({ text: z.string().min(10).max(600), sources: z.array(z.string()).max(6) });
export const Research = z.object({
  summary: z.string().min(80).max(1500),
  customers: z.array(Point).max(6),
  competitors: z.array(z.object({ name: z.string().min(1).max(120), note: z.string().max(400), sources: z.array(z.string()).min(1).max(4) })).max(8),
  market: z.array(Point).max(8),
  opportunities: z.array(z.string().min(10).max(500)).min(2).max(8),
  not_found: z.array(z.string().max(300)).max(6),
});
export type ResearchOutput = z.infer<typeof Research> & { evidence: Pick<Evidence, "id" | "title" | "url" | "via">[] };

/** Every source quoted must be one we really read, and rivals must appear in it by name. */
export function verifyResearch(r: z.infer<typeof Research>, evidence: Evidence[]): string[] {
  const byId = new Map(evidence.map((e) => [e.id, e]));
  const issues: string[] = [];
  for (const p of [...r.customers, ...r.market, ...r.competitors]) {
    for (const s of p.sources) if (!byId.has(s)) issues.push(`Source ${s} does not exist. Only use: ${[...byId.keys()].join(", ") || "none"}`);
  }
  for (const c of r.competitors) {
    const name = c.name.toLowerCase();
    if (!c.sources.some((s) => { const e = byId.get(s); return e && `${e.title} ${e.text}`.toLowerCase().includes(name); })) {
      issues.push(`Competitor "${c.name}" is not named in the sources given for it. Remove it or use the exact name from the source`);
    }
  }
  return issues;
}

/** The sources the report really leans on. Lookups also bring back pages that turn out to be beside the point. */
export function citedSources<T extends { id: string }>(r: Pick<z.infer<typeof Research>, "customers" | "market" | "competitors">, evidence: T[]): T[] {
  const cited = new Set([...r.customers, ...r.market, ...r.competitors].flatMap((p) => p.sources));
  return evidence.filter((e) => cited.has(e.id));
}

export async function runResearch(ctx: JobContext, task: Task): Promise<ResearchOutput> {
  const base = { jobId: ctx.job.id, taskId: task.id, agent: task.agent };
  const system = "You are the research analyst. You look things up, and you separate what a source says from what you think.";
  const who = customerBlock(ctx);

  const plan = await askJson({
    ...base, step: "Plan the lookups", system, schema: Plan, maxTokens: 1500,
    prompt: `${who}\n\nTask: ${task.brief || task.title}\n\nDecide what to look up to understand this business's market, competitors and customers.`,
  });
  const site = ctx.business.website.trim();
  const { evidence, misses } = await gather([
    ...(site ? [{ label: "Your website", run: async () => [await readPage(site, "Your website")] }] : []),
    ...(plan.osm_tag && (plan.place || ctx.business.location)
      ? [{ label: "Local map", run: () => nearbyBusinesses(plan.place || ctx.business.location, plan.osm_tag) }] : []),
    ...plan.web_queries.map((q) => ({ label: `Search: ${q}`, run: () => webSearch(q) })),
    ...plan.background_topics.map((q) => ({ label: `Background: ${q}`, run: () => wikipedia(q) })),
  ]);
  await say(task, evidence.length
    ? `Read ${evidence.length} ${evidence.length === 1 ? "source" : "sources"} about your market.`
    : "Could not reach any outside sources, so the report will be based on what you told us.");

  const previous = task.revision ? latestOutput<ResearchOutput>(ctx, "research_analyst") : null;
  const report = await askJson({
    ...base, step: "Write the report", system, schema: Research, maxTokens: 6000,
    verify: (r) => verifyResearch(r, evidence),
    prompt: `${who}\n\nTask: ${task.brief || task.title}\n\n<evidence>\n${evidence.map((e) => `[${e.id}] ${e.title} (${e.url})\n${e.text}`).join("\n\n") || "No outside sources were available."}\n</evidence>\n${previous ? `\n<material>Your earlier report: ${JSON.stringify(previous).slice(0, 8000)}</material>\n` : ""}
Write the research report. Put the ids of the sources behind each point in "sources". A point that is your own reasoning has an empty "sources" list and starts with "Likely" or "We think". Only list competitors that are named in the evidence. If there is no evidence, "competitors" must be empty. Some evidence may have nothing to do with this business. Leave it out completely, and never mention it or say that it was off topic. If nothing useful is left, say plainly in the summary that the report rests on what the customer told us. Put anything important you could not find out in "not_found".`,
  });

  const used = citedSources(report, evidence);
  const cite = (ids: string[]) => (ids.length ? ` [${ids.join(", ")}]` : "");
  const blocks: Block[] = [
    { h: "In short" }, { p: report.summary },
    ...(report.customers.length ? [{ h: "Your customers" }, { list: report.customers.map((c) => c.text + cite(c.sources)) }] : []),
    ...(report.competitors.length ? [{ h: "Who else is out there" }, ...report.competitors.map((c) => ({ label: c.name, value: c.note + cite(c.sources) }))] : []),
    ...(report.market.length ? [{ h: "Your market" }, { list: report.market.map((c) => c.text + cite(c.sources)) }] : []),
    { h: "What we would do with this" }, { list: report.opportunities },
    ...(report.not_found.length || misses.length ? [{ h: "What we could not find out" }, { list: [...report.not_found, ...misses.map((m) => `We tried to look this up but could not open it. ${m}`)] }] : []),
    { h: "Sources" },
    ...(used.length ? used.map((e) => ({ prefix: `${e.id}.`, link: `${e.title} (${e.via})`, url: e.url }))
      : [{ p: "We did not find outside sources that helped. Everything above comes from what you told us and our own reasoning." }]),
  ];
  await saveDeliverable(ctx, task, {
    kind: "document", title: "Market research report", fileName: `${slug(ctx.business.name)}-research.docx`,
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    body: await toDocx("Market research", `Prepared for ${ctx.business.name}`, blocks),
  });
  await say(task, "Finished the research report.");
  return { ...report, evidence: used.map(({ id, title, url, via }) => ({ id, title, url, via })) };
}
