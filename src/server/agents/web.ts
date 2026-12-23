import "server-only";
import JSZip from "jszip";
import { FONTS, fontFile } from "../tools/brand-render";
import { checkSite, knownFacts, parseFiles, type SiteFiles } from "../tools/site-check";
import { readableOn } from "../tools/svg";
import { must, serviceDb } from "../db";
import { buyPageCheck } from "../finance/spending";
import type { ContentOutput } from "./content";
import { type JobContext, customerBlock, latestOutput, readStored, saveDeliverable, say, slug } from "./context";
import type { DesignOutput } from "./design";
import { askText } from "./llm";
import type { Task } from "@/lib/types";

export interface WebOutput { files: SiteFiles; checks: { rounds: number; paidCheck: string } }

const FORMAT = `Answer only with files, each starting on its own line like this:
=== FILE index.html ===
(the full file)
=== FILE styles.css ===
(the full file)`;

/** Leaves room to save the files before the host stops the function at 300 seconds. */
const OPTIONAL_WORK_UNTIL_MS = 150_000;

export async function runWeb(ctx: JobContext, task: Task): Promise<WebOutput> {
  const started = Date.now();
  const copy = latestOutput<ContentOutput>(ctx, "content_strategist")?.copy;
  const design = latestOutput<DesignOutput>(ctx, "graphic_designer");
  if (!copy || !design) throw new Error("The website needs finished words and design first");
  const previous = task.revision ? latestOutput<WebOutput>(ctx, "web_developer") : null;

  const fonts = [...new Set([`${design.heading_font}:700`, `${design.body_font}:400`, `${design.body_font}:700`])]
    .map((k) => k.split(":") as [keyof typeof FONTS, string]);
  const fontCss = fonts.map(([id, w]) =>
    `@font-face{font-family:"${FONTS[id].name}";font-weight:${w};font-display:swap;src:url("${id}-${w}.woff2") format("woff2")}`).join("\n") + "\n";
  const assets: Record<string, Buffer | string> = {
    "logo.svg": await readStored(design.assets.logo), "symbol.svg": await readStored(design.assets.mark),
    "illustration.svg": await readStored(design.assets.illustration),
    ...Object.fromEntries(fonts.map(([id, w]) => [`${id}-${w}.woff2`, fontFile(id, Number(w) as 400 | 700)])),
  };
  const names = [...Object.keys(assets), "fonts.css"];
  const who = customerBlock(ctx);
  const facts = knownFacts(who);
  const { palette: c } = design;
  const spec = `${who}

<material>
Words to use, exactly as written: ${JSON.stringify(copy)}
Colours: ${JSON.stringify(c)}. Text on the main colour is ${readableOn(c.primary)}.
Heading font: "${FONTS[design.heading_font].name}", ${FONTS[design.heading_font].fallback}. Body font: "${FONTS[design.body_font].name}", ${FONTS[design.body_font].fallback}.
Files that already exist beside your pages: fonts.css (loads both fonts), logo.svg (wide, with the name), symbol.svg (square), illustration.svg (portrait 4:5, alt text: ${design.illustration_alt}).
</material>`;
  const rules = `Rules:
- Plain HTML and CSS, with a small script.js only if the customer asked for something interactive. Link fonts.css and styles.css. symbol.svg is the favicon.
- Works from a phone to a wide screen. No sideways scrolling. Tap targets at least 44px. Visible focus styles. Respect prefers-reduced-motion.
- Semantic HTML: header with nav, main, one h1, sections with the ids from the words, footer. A section with id "contact" shows only the contact details in the customer information. If there are none, invite people to visit or get in touch without inventing details.
- Every link must lead somewhere that exists. No forms that pretend to send. A mailto: or tel: link is fine when the customer gave that detail.
- Nothing may load from another website.
- Layout: art-direct it for this business. Use the illustration large, vary the rhythm between sections, use type size and whitespace for order. Avoid three identical cards in a row, gradients, glass effects, glowing shadows and pill-shaped everything.`;

  const ask = (step: string, prompt: string) => askText({
    jobId: ctx.job.id, taskId: task.id, agent: task.agent, step, maxTokens: 24_000,
    system: "You are the web developer. You hand-write clean, accessible, fast websites with real typographic care.", prompt,
  });
  const show = (f: SiteFiles) => Object.entries(f).map(([n, b]) => `=== FILE ${n} ===\n${b}`).join("\n");

  let files = parseFiles(await ask("Build the website", previous
    ? `${spec}\n\n${rules}\n\nThe current website:\n${show(previous.files)}\n\nChange it as follows, keep everything else: ${task.brief}\n\nSend back every file in full.\n${FORMAT}`
    : `${spec}\n\nTask: ${task.brief || task.title}\n\n${rules}\n\nBuild the website.\n${FORMAT}`));
  let issues = checkSite(files, names, facts);
  let rounds = 0;
  const repair = async (found: string[]) => {
    rounds++;
    const fixed = parseFiles(await ask(`Fix problems (${rounds})`,
      `${spec}\n\n${rules}\n\nThis website has problems:\n${found.slice(0, 30).map((i) => `- ${i}`).join("\n")}\n\nThe website now:\n${show(files)}\n\nFix every problem and change nothing else. Send back each file you changed, in full.\n${FORMAT}`));
    return { ...files, ...fixed };
  };
  while (issues.length && rounds < 3) {
    files = await repair(issues);
    issues = checkSite(files, names, facts);
  }
  if (issues.length) throw new Error(`The website did not pass our checks: ${issues.slice(0, 5).join("; ")}`);
  await say(task, "Built the website and checked every page, link and picture.");

  // An outside second opinion, bought from the job's budget if the rules allow it.
  // The site is already good to deliver, so a refusal never holds up the work.
  const bought = Date.now() - started < OPTIONAL_WORK_UNTIL_MS
    ? await buyPageCheck(ctx, task, files["index.html"]!, files["styles.css"] ?? "")
    : { outcome: "Skipped, the build took too long" };
  if ("report" in bought && bought.report?.issues.length && Date.now() - started < OPTIONAL_WORK_UNTIL_MS) {
    const better = await repair(bought.report.issues.map((i) => `${i.title}: ${i.detail}`));
    if (!checkSite(better, names, facts).length) files = better;
  }

  const all: Record<string, Buffer | string> = { ...files, ...assets, "fonts.css": fontCss };
  const zip = new JSZip();
  for (const [n, b] of Object.entries(all)) {
    zip.file(n, b);
    await saveSiteFile(ctx, task, n, b);
  }
  zip.file("READ ME FIRST.txt", `Your website, by BizMate\n\nTo see it on your computer, open index.html.\nTo put it online, upload everything in this folder to any web host. Netlify Drop (https://app.netlify.com/drop) lets you do this for free by dragging the folder onto the page.\n\nThe fonts are open source (SIL Open Font License) and may be used freely.\n`);
  await saveDeliverable(ctx, task, {
    kind: "website", title: "Your website", fileName: `${slug(ctx.business.name)}-website.zip`, mime: "application/zip",
    body: await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }),
  });
  return { files, checks: { rounds, paidCheck: bought.outcome } };
}

const MIME: Record<string, string> = {
  html: "text/html", css: "text/css", js: "text/javascript", svg: "image/svg+xml", woff2: "font/woff2", png: "image/png",
};
export const siteMime = (name: string) => MIME[name.split(".").pop() ?? ""] ?? "application/octet-stream";

async function saveSiteFile(ctx: JobContext, task: Task, name: string, body: Buffer | string) {
  await must(serviceDb().storage.from("files").upload(
    `${ctx.job.business_id}/${ctx.job.id}/${task.id}/site/${name}`, Buffer.from(body as string),
    { contentType: siteMime(name), upsert: true }));
}
