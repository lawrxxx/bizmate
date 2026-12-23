import "server-only";
import { z } from "zod";
import { toDocx, type Block } from "../tools/documents";
import { knownFacts } from "../tools/site-check";
import { type JobContext, customerBlock, latestOutput, saveDeliverable, say, slug } from "./context";
import { askJson } from "./llm";
import type { ResearchOutput } from "./research";
import type { Task } from "@/lib/types";

const Social = z.object({ channel: z.string().max(40), text: z.string().min(20).max(900), image_idea: z.string().max(300) });
export const Copy = z.object({
  voice: z.string().min(20).max(400).describe("How the business should sound, in two sentences"),
  page_title: z.string().min(10).max(70),
  page_description: z.string().min(50).max(170),
  headline: z.string().min(4).max(90),
  subheadline: z.string().min(20).max(240),
  main_button: z.string().min(2).max(30),
  sections: z.array(z.object({
    id: z.string().regex(/^[a-z][a-z0-9-]{1,24}$/), heading: z.string().min(3).max(90),
    body: z.string().min(30).max(900), points: z.array(z.object({ title: z.string().max(80), text: z.string().max(300) })).max(6),
  })).min(3).max(7),
  questions: z.array(z.object({ q: z.string().min(8).max(160), a: z.string().min(10).max(500) })).max(6),
  closing: z.object({ heading: z.string().max(90), text: z.string().max(300) }),
});
const Campaign = z.object({
  voice: z.string().min(20).max(400),
  plan_summary: z.string().min(60).max(900),
  posts: z.array(Social).min(4).max(12),
  calendar: z.array(z.object({ week: z.number().int().min(1).max(8), focus: z.string().max(160), actions: z.array(z.string().max(240)).min(1).max(5) })).min(2).max(8),
});
export type CopyOutput = z.infer<typeof Copy>;
export type ContentOutput = { copy?: CopyOutput; campaign?: z.infer<typeof Campaign> };

const factProblems = (value: unknown, known: string) => {
  const text = JSON.stringify(value), facts = knownFacts(known), found = knownFacts(text);
  return [
    ...found.emails.filter((e) => !facts.emails.includes(e)).map((e) => `${e} was not given by the customer. Remove it`),
    ...found.phones.filter((p) => !facts.phones.some((k) => k.endsWith(p.slice(-8)))).map((p) => `Phone number ${p} was not given by the customer. Remove it`),
    ...(/lorem ipsum|\[(?:your|insert|name|phone|address)/i.test(text) ? ["Remove placeholder text"] : []),
  ];
};

export async function runContent(ctx: JobContext, task: Task): Promise<ContentOutput> {
  const research = latestOutput<ResearchOutput>(ctx, "research_analyst");
  const previous = task.revision ? latestOutput<ContentOutput>(ctx, "content_strategist") : null;
  const who = customerBlock(ctx);
  const base = {
    jobId: ctx.job.id, taskId: task.id, agent: task.agent, maxTokens: 6000,
    system: "You are the content strategist. You write words that sound like this business, are specific, and tell the reader what to do next. Short sentences. No clichés like 'unlock', 'elevate' or 'passion for excellence'.",
  };
  const material = `${who}\n${research ? `\n<material>Research: ${JSON.stringify({ summary: research.summary, customers: research.customers, opportunities: research.opportunities }).slice(0, 7000)}</material>\n` : ""}${previous ? `\n<material>Your earlier version: ${JSON.stringify(previous).slice(0, 12000)}</material>\n` : ""}\nTask: ${task.brief || task.title}\n`;
  const out: ContentOutput = {};
  const docs: { title: string; file: string; blocks: Block[] }[] = [];

  if (ctx.job.services.includes("website")) {
    const copy = await askJson({
      ...base, step: "Write the website words", schema: Copy, verify: (v) => factProblems(v, who),
      prompt: `${material}\nWrite the words for a one-page website. Each section "id" is a short lowercase name for its link, like "services". Do not use "contact" as an id, the contact section is added separately. Only include questions that can be answered truthfully from the information given.`,
    });
    out.copy = copy;
    docs.push({
      title: "Website copy", file: "website-copy", blocks: [
        { label: "How it should sound", value: copy.voice }, { h: copy.headline }, { p: copy.subheadline }, { label: "Main button", value: copy.main_button },
        ...copy.sections.flatMap((s): Block[] => [{ h: s.heading }, { p: s.body }, ...s.points.map((p) => ({ label: p.title, value: p.text }))]),
        ...(copy.questions.length ? [{ h: "Questions and answers" }, ...copy.questions.flatMap((q): Block[] => [{ h3: q.q }, { p: q.a }])] : []),
        { h: copy.closing.heading }, { p: copy.closing.text }, { h: "For search engines" },
        { label: "Page title", value: copy.page_title }, { label: "Description", value: copy.page_description },
      ],
    });
  } else {
    const c = await askJson({
      ...base, step: "Write the campaign", schema: Campaign, verify: (v) => factProblems(v, who),
      prompt: `${material}\nWrite a content plan with ready-to-post pieces that fits what the customer asked for.`,
    });
    out.campaign = c;
    docs.push({
      title: "Content plan and posts", file: "content-plan", blocks: [
        { h: "The plan" }, { p: c.plan_summary }, { label: "How it should sound", value: c.voice }, { h: "Week by week" },
        ...c.calendar.flatMap((w): Block[] => [{ h3: `Week ${w.week}: ${w.focus}` }, { list: w.actions }]), { h: "Ready to post" },
        ...c.posts.flatMap((p, i): Block[] => [{ h3: `${i + 1}. ${p.channel}` }, { p: p.text }, { label: "Picture idea", value: p.image_idea }]),
      ],
    });
  }
  for (const d of docs) {
    await saveDeliverable(ctx, task, {
      kind: "document", title: d.title, fileName: `${slug(ctx.business.name)}-${d.file}.docx`,
      mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      body: await toDocx(d.title, `Prepared for ${ctx.business.name}`, d.blocks),
    });
    await say(task, `Finished: ${d.title.toLowerCase()}.`);
  }
  return out;
}
