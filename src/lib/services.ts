import type { AgentKind } from "./types";
import { parseUsdc } from "./money";

/**
 * What BizMate sells and what it costs. Prices are set here, never by a model.
 * They are kept small because this version runs on test money, and the free
 * test-money tap gives out 20 dollars at a time.
 */
export const SERVICES = {
  research: {
    label: "Market research",
    short: "Know your market, your competitors and your customers",
    detail: "A written report with its sources listed",
    price: parseUsdc("3"),
    agent: "research_analyst",
  },
  content: {
    label: "Writing and content",
    short: "Website words, social posts and campaign plans",
    detail: "Ready-to-use copy in your tone of voice",
    price: parseUsdc("3"),
    agent: "content_strategist",
  },
  design: {
    label: "Brand and graphics",
    short: "A logo, colours and ready-to-post graphics",
    detail: "Logo files, colour palette and a social banner",
    price: parseUsdc("4"),
    agent: "graphic_designer",
  },
  website: {
    label: "Website",
    short: "A complete site for your business",
    detail: "Built, checked and ready to put online",
    price: parseUsdc("5"),
    agent: "web_developer",
  },
} as const satisfies Record<string, { label: string; short: string; detail: string; price: bigint; agent: AgentKind }>;

export type Service = keyof typeof SERVICES;
export const SERVICE_IDS = Object.keys(SERVICES) as Service[];

/** Share of the price that may go to outside services, and the cap on one payment. */
export const SPEND_LIMIT_BPS = 1000n; // 10%
export const PAYMENT_LIMIT_BPS = 500n; // 5%

/** A website needs its research, words and look first, so those come with it. */
export function expandServices(wanted: readonly Service[]): Service[] {
  const set = new Set<Service>(wanted);
  if (set.has("website")) SERVICE_IDS.forEach((s) => set.add(s));
  return SERVICE_IDS.filter((s) => set.has(s));
}

export const MAX_REVISIONS = 2;
export const WORK_DAYS = 14;
export const REVIEW_DAYS = 7;
