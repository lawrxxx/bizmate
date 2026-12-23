import "server-only";
import { randomUUID } from "node:crypto";
import JSZip from "jszip";
import { z } from "zod";
import { PAYMENT_LIMIT_BPS, SERVICES, SERVICE_IDS, SPEND_LIMIT_BPS, expandServices, type Service } from "@/lib/services";
import type { AgentKind, Deliverable, Task, TaskKind } from "@/lib/types";
import { audit, maybe, must, note, serviceDb } from "../db";
import { operator } from "../stellar/config";
import { queueTx, settle } from "../stellar/driver";
import { type JobContext, customerBlock, readStored, saveDeliverable, slug } from "./context";
import { askJson } from "./llm";

const TITLES: Record<Service, string> = {
  research: "Research your market", content: "Write the words", design: "Design the look", website: "Build the website",
};
/** Who has to finish before whom. The order is ours to set, not the model's. */
const NEEDS: Record<Service, Service[]> = {
  research: [], content: ["research"], design: ["research"], website: ["content", "design"],
};

export interface PlannedTask { id: string; agent: AgentKind; kind: TaskKind; title: string; brief: string; position: number; depends_on: string[] }

export function buildTasks(services: Service[], briefs: Partial<Record<Service, string>>, titles: Partial<Record<Service, string>> = {}): PlannedTask[] {
  const ids = Object.fromEntries(services.map((s) => [s, randomUUID()])) as Record<Service, string>;
  const work: PlannedTask[] = services.map((s, i) => ({
    id: ids[s], agent: SERVICES[s].agent, kind: "work", title: titles[s] ?? TITLES[s], brief: briefs[s] ?? "", position: i + 1,
    depends_on: NEEDS[s].filter((n) => services.includes(n)).map((n) => ids[n]),
  }));
  return [...work, {
    id: randomUUID(), agent: "coordinator", kind: "handover", title: "Check everything and hand it over", brief: "",
    position: work.length + 1, depends_on: work.map((t) => t.id),
  }];
}

export function priceFor(services: Service[]) {
  const line_items = services.map((s) => ({ label: SERVICES[s].label, detail: SERVICES[s].detail, amount: Number(SERVICES[s].price) }));
  const price = services.reduce((n, s) => n + SERVICES[s].price, 0n);
  return { line_items, price, spendLimit: (price * SPEND_LIMIT_BPS) / 10_000n, paymentLimit: (price * PAYMENT_LIMIT_BPS) / 10_000n };
}

const PlanSchema = z.object({
  can_do: z.boolean().describe("False only if the request is outside our four services, or unlawful, deceptive or harmful"),
  why_not: z.string().max(400).describe("If can_do is false, a kind explanation for the customer. Otherwise empty."),
  title: z.string().min(4).max(80).describe('A short name for the job, like "Website for Alder Bakery"'),
  services: z.array(z.enum(SERVICE_IDS as [Service, ...Service[]])).max(4),
  summary: z.string().min(40).max(900).describe("What we will do and what they get, written to the customer as 'you'"),
  deliverables: z.array(z.string().min(5).max(200)).min(1).max(10),
  assumptions: z.array(z.string().min(5).max(240)).max(6),
  briefs: z.object({
    research: z.string().max(900), content: z.string().max(900), design: z.string().max(900), website: z.string().max(900),
  }).describe("Instructions for each colleague. Empty for services not used."),
});

const WHAT_WE_MAKE = `What each service produces, promise nothing beyond this:
- research: one written report on customers, competitors and market, with sources
- content: for a website job, the website's words. Otherwise a content plan with ready-to-post pieces
- design: a logo, a logo symbol, an illustration, a social media banner, a colour and font sheet
- website: a one-page or small multi-page website, delivered as files the customer can put online. No online shop, booking system, logins, or hosting`;

export async function runPlan(ctx: JobContext, task: Task) {
  const wanted = ctx.job.services as Service[];
  const plan = await askJson({
    jobId: ctx.job.id, taskId: task.id, agent: "coordinator", step: "Prepare the proposal", schema: PlanSchema, maxTokens: 4000,
    system: "You are the project lead. You turn a customer's request into a clear, honest proposal.",
    verify: (p) => (p.can_do && !p.services.length && !wanted.length ? ["Choose at least one service"] : []),
    prompt: `${customerBlock(ctx)}\n${ctx.files.length ? `They attached: ${ctx.files.map((f) => f.name).join(", ")}. We cannot use attachments automatically, so say in assumptions that our team keeps them on file for reference.\n` : ""}\n${WHAT_WE_MAKE}\n\n${wanted.length ? `The customer picked: ${wanted.join(", ")}. Use exactly those.` : "The customer did not pick a service. Choose the fewest that fully answer the request."} A website always includes research, content and design.\n\nDo not mention prices, AI, agents or delivery dates. If they asked for something we do not make, say so plainly in assumptions.`,
  });
  if (!plan.can_do) {
    await maybe(serviceDb().from("jobs").update({ status: "cancelled", closed_at: new Date().toISOString() }).eq("id", ctx.job.id).eq("status", "planning"));
    await note(ctx.job.id, "coordinator", plan.why_not || "Sorry, this isn't something we can help with.");
    await audit("coordinator", "job.turned_down", ctx.job.id, ctx.job.business_id, { reason: plan.why_not });
    return { turned_down: plan.why_not };
  }
  const services = expandServices(wanted.length ? wanted : plan.services);
  const p = priceFor(services);
  await must(serviceDb().rpc("save_proposal", {
    p_job: ctx.job.id, p_title: plan.title, p_services: services, p_summary: plan.summary, p_deliverables: plan.deliverables,
    p_assumptions: plan.assumptions, p_line_items: p.line_items, p_price: p.price.toString(),
    p_spend_limit: p.spendLimit.toString(), p_payment_limit: p.paymentLimit.toString(),
    p_tasks: buildTasks(services, plan.briefs),
  }));
  return { services };
}

const ReviseSchema = z.object({
  changes: z.array(z.object({ service: z.enum(SERVICE_IDS as [Service, ...Service[]]), instruction: z.string().min(5).max(1200) })).min(1).max(4),
});

/** Picks only the steps a change touches. A new look or new words also mean a website update. */
export function revisionServices(changed: Service[], onJob: Service[]): Service[] {
  const set = new Set(changed.filter((s) => onJob.includes(s)));
  if (onJob.includes("website") && (set.has("content") || set.has("design"))) set.add("website");
  return SERVICE_IDS.filter((s) => set.has(s));
}

export async function runRevise(ctx: JobContext, task: Task) {
  const onJob = ctx.job.services as Service[];
  const r = await askJson({
    jobId: ctx.job.id, taskId: task.id, agent: "coordinator", step: "Plan the changes", schema: ReviseSchema, maxTokens: 2500,
    system: "You are the project lead. You pass a customer's change request to the right colleagues.",
    verify: (v) => (v.changes.some((c) => onJob.includes(c.service)) ? [] : [`Choose from: ${onJob.join(", ")}`]),
    prompt: `${customerBlock(ctx)}\n\nThis job includes: ${onJob.join(", ")}.\n<customer>Change request: ${task.brief}</customer>\n\nGive clear instructions to only the colleagues whose work must change. Wording is content, look is design, layout and behaviour is website.`,
  });
  const briefs = Object.fromEntries(r.changes.map((c) => [c.service, c.instruction])) as Partial<Record<Service, string>>;
  const services = revisionServices(r.changes.map((c) => c.service), onJob);
  if (services.includes("website") && !briefs.website) briefs.website = `Use the updated words and design. The customer asked: ${task.brief}`;
  const titles = Object.fromEntries(services.map((s) => [s, `Update: ${SERVICES[s].label.toLowerCase()}`]));
  await maybe(serviceDb().rpc("add_tasks", { p_job: ctx.job.id, p_revision: task.revision, p_tasks: buildTasks(services, briefs, titles) }));
  return { services };
}

/** Confirms that everything promised is really there, bundles it, and starts the review. */
export async function runHandover(ctx: JobContext, task: Task, worker: string) {
  const db = serviceDb();
  const all = (await must(db.from("deliverables").select("*").eq("job_id", ctx.job.id).neq("kind", "archive").order("created_at"))) as Deliverable[];
  const current = latestDeliverables(all);
  for (const s of ctx.job.services as Service[]) {
    if (!current.some((d) => d.agent === SERVICES[s].agent)) throw new Error(`Nothing was delivered for ${s}`);
  }
  const zip = new JSZip();
  for (const d of current) {
    const body = await readStored(d.path);
    if (!body.length) throw new Error(`${d.file_name} is empty`);
    zip.file(d.file_name, body);
  }
  await saveDeliverable(ctx, task, {
    kind: "archive", title: "Everything in one download", fileName: `${slug(ctx.job.title)}-all-files.zip`, mime: "application/zip",
    body: await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }),
  });
  if (ctx.job.delivered_at) {
    await maybe(db.rpc("reopen_review", { p_job: ctx.job.id }));
    await note(ctx.job.id, "coordinator", "Your changes are done and ready to review.");
  } else {
    const key = `job:${ctx.job.id}:deliver`;
    await queueTx({ key, kind: "deliver", source: operator().publicKey(), jobId: ctx.job.id, businessId: ctx.job.business_id });
    await settle(key, worker, 30_000); // if it is slow, the queue finishes it
  }
  return { files: current.length };
}

/** Only the newest round from each part of the team. */
export function latestDeliverables<T extends { agent: AgentKind; revision: number }>(all: T[]): T[] {
  const newest = new Map<AgentKind, number>();
  for (const d of all) newest.set(d.agent, Math.max(newest.get(d.agent) ?? 0, d.revision));
  return all.filter((d) => d.revision === newest.get(d.agent));
}
