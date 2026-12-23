import "server-only";
import { z } from "zod";
import { FONTS, renderBrand, type FontId } from "../tools/brand-render";
import { cleanSvg, contrast, ensureContrast } from "../tools/svg";
import { type JobContext, customerBlock, latestOutput, saveDeliverable, say, slug } from "./context";
import { askJson } from "./llm";
import type { ResearchOutput } from "./research";
import type { Task } from "@/lib/types";

const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const FontIds = z.enum(Object.keys(FONTS) as [FontId, ...FontId[]]);
const Brand = z.object({
  idea: z.string().min(30).max(600).describe("The thinking behind the look, for the customer"),
  palette: z.object({
    ink: Hex.describe("text"), paper: Hex.describe("page background"), primary: Hex.describe("main brand colour"),
    accent: Hex.describe("small highlights"), soft: Hex.describe("quiet background tint"),
  }),
  heading_font: FontIds, body_font: FontIds,
  mark_svg: z.string().min(40).max(8000).describe('A complete <svg viewBox="0 0 100 100"> logo symbol'),
  illustration_svg: z.string().min(80).max(24000).describe('A complete <svg viewBox="0 0 800 1000"> illustration'),
  illustration_alt: z.string().min(10).max(200),
  social_headline: z.string().min(4).max(80), social_subline: z.string().min(4).max(140),
});
export type DesignOutput = Pick<z.infer<typeof Brand>, "idea" | "palette" | "heading_font" | "body_font" | "illustration_alt"> & {
  assets: { logo: string; mark: string; illustration: string };
};

function verify(b: z.infer<typeof Brand>) {
  const issues: string[] = [];
  for (const k of ["mark_svg", "illustration_svg"] as const) {
    try {
      const { shapes } = cleanSvg(b[k]);
      if (k === "illustration_svg" && shapes < 8) issues.push("illustration_svg is too bare. Compose a real scene or arrangement");
    } catch (e) { issues.push(`${k}: ${(e as Error).message}`); }
  }
  if (contrast(b.palette.primary, b.palette.paper) < 1.5) issues.push("palette: primary and paper are too similar");
  return issues;
}

export async function runDesign(ctx: JobContext, task: Task): Promise<DesignOutput> {
  const research = latestOutput<ResearchOutput>(ctx, "research_analyst");
  const previous = task.revision ? latestOutput<DesignOutput>(ctx, "graphic_designer") : null;
  const brand = await askJson({
    jobId: ctx.job.id, taskId: task.id, agent: task.agent, step: "Design the brand", schema: Brand, verify, maxTokens: 14_000,
    system: "You are the graphic designer. You draw in SVG with flat, confident shapes and a clear idea taken from this particular trade. You avoid stock looks: no purple gradients, no generic swooshes, no initials in a circle.",
    prompt: `${customerBlock(ctx)}\n${research ? `\n<material>Research: ${research.summary}</material>\n` : ""}${previous ? `\n<material>Your earlier design: ${JSON.stringify(previous)}</material>\n` : ""}\nTask: ${task.brief || task.title}\n
Design a small brand kit. Fonts to choose from: ${Object.entries(FONTS).map(([k, f]) => `${k} (${f.mood})`).join(", ")}.
Drawing rules: use only path, rect, circle, ellipse, line, polyline, polygon, g, defs, linearGradient, clipPath. No text, no <style>, no images, no CSS classes. Colours come from your palette. The mark must still read at 24 pixels. The illustration shows something real from this business's world, cropped and composed with intent.`,
  });
  const p = brand.palette;
  const palette = { ...p, ink: ensureContrast(p.ink, p.paper, 7), primary: ensureContrast(p.primary, p.paper, 4.5) };
  const r = renderBrand({
    name: ctx.business.name, markSvg: brand.mark_svg, illustrationSvg: brand.illustration_svg, palette,
    headline: brand.social_headline, subline: brand.social_subline, headingFont: brand.heading_font, bodyFont: brand.body_font,
  });
  const n = slug(ctx.business.name);
  const save = (title: string, fileName: string, mime: string, body: Buffer | string) =>
    saveDeliverable(ctx, task, { kind: "image", title, fileName, mime, body });
  const logo = await save("Logo (scales to any size)", `${n}-logo.svg`, "image/svg+xml", r.logoSvg);
  await save("Logo", `${n}-logo.png`, "image/png", r.logoPng);
  const mark = await save("Logo symbol", `${n}-symbol.svg`, "image/svg+xml", r.markSvg);
  const illustration = await save("Illustration", `${n}-illustration.svg`, "image/svg+xml", r.illustrationSvg);
  await save("Social media banner", `${n}-social-banner.png`, "image/png", r.socialPng);
  await save("Colours and fonts", `${n}-brand-sheet.png`, "image/png", r.sheetPng);
  await say(task, "Finished the logo, colours, illustration and social banner.");
  return {
    idea: brand.idea, palette, heading_font: brand.heading_font, body_font: brand.body_font,
    illustration_alt: brand.illustration_alt, assets: { logo: logo.path, mark: mark.path, illustration: illustration.path },
  };
}
