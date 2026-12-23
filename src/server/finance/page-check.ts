import * as cheerio from "cheerio";
import { z } from "zod";

export const PageCheckRequest = z.object({ html: z.string().min(20).max(400_000), css: z.string().max(200_000).default("") });
export const PageReport = z.object({
  score: z.number().int().min(0).max(100),
  issues: z.array(z.object({ title: z.string().max(120), detail: z.string().max(400) })).max(20),
  measured: z.record(z.string(), z.number()),
});
export type PageReport = z.infer<typeof PageReport>;

/** A second look at a page: reading order, link wording, search snippets, weight, phone layout. */
export function checkPage(html: string, css: string): PageReport {
  const $ = cheerio.load(html);
  const issues: PageReport["issues"] = [];
  const add = (title: string, detail: string) => issues.push({ title, detail });
  let last = 0;
  $("h1,h2,h3,h4,h5,h6").each((_, e) => {
    const level = Number((e as { name: string }).name[1]);
    if (last && level > last + 1) add("Heading level skipped", `"${$(e).text().trim().slice(0, 60)}" jumps from h${last} to h${level}`);
    last = level;
  });
  $("a").each((_, e) => {
    const t = ($(e).text().trim() || $(e).attr("aria-label") || $(e).find("img").attr("alt") || "").toLowerCase();
    if (!t) add("Link without words", `The link to ${$(e).attr("href")} has no text`);
    else if (["click here", "here", "read more", "more", "link"].includes(t)) add("Unclear link", `"${t}" does not say where it goes`);
  });
  const title = $("title").text().trim(), desc = $('meta[name="description"]').attr("content")?.trim() ?? "";
  if (title.length > 65) add("Title too long", `Search results cut titles after about 60 characters. This one has ${title.length}`);
  if (desc.length > 170) add("Description too long", `Search results cut descriptions after about 160 characters. This one has ${desc.length}`);
  const words = $("main").text().trim().split(/\s+/).length;
  if (words < 80) add("Very little text", `The page has ${words} words. Visitors and search engines need more to go on`);
  if (!$("nav").length) add("No navigation", "Add a nav element with links to the main sections");
  if (!$("footer").length) add("No footer", "Add a footer element");
  $("nav").each((i, e) => { if ($("nav").length > 1 && !$(e).attr("aria-label")) add("Navigation without a name", `Navigation ${i + 1} needs an aria-label`); });
  if (!/@media/.test(css + $("style").text())) add("No phone layout", "The styles have no @media rules");
  if (!/:focus/.test(css + $("style").text())) add("No focus style", "People who use a keyboard cannot see where they are");
  const kb = Math.round((html.length + css.length) / 1024);
  if (kb > 200) add("Heavy page", `The page and its styles weigh ${kb} KB`);
  const unique = issues.slice(0, 20);
  return { score: Math.max(0, 100 - unique.length * 8), issues: unique, measured: { words, headings: $("h1,h2,h3").length, links: $("a").length, kilobytes: kb } };
}
