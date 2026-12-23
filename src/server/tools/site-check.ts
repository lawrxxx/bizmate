import * as cheerio from "cheerio";

export type SiteFiles = Record<string, string>;
const TEXT_FILE = /^(?:[a-z0-9][a-z0-9-]*)\.(?:html|css|js)$/;
const MIME: Record<string, string> = {
  html: "text/html", css: "text/css", js: "text/javascript", svg: "image/svg+xml", woff2: "font/woff2",
};
export const siteMime = (name: string) => MIME[name.split(".").pop() ?? ""] ?? "application/octet-stream";
export const MAX_SITE_BYTES = 600_000;

/** Reads the `=== FILE name ===` format the web developer agent answers in. */
/** Files we supply ourselves, like the logo, are left out if the answer repeats them. */
export function parseFiles(answer: string, supplied: string[] = []): SiteFiles {
  const files: SiteFiles = {};
  const parts = answer.split(/^={3,}\s*FILE:?\s+([^\s=]+)\s*={3,}\s*$/m);
  for (let i = 1; i < parts.length; i += 2) {
    const body = parts[i + 1]!.replace(/^\s*```[a-z]*\n/, "").replace(/\n```\s*$/, "").replace(/^={3,}\s*END.*$/m, "").trim();
    const name = parts[i]!.replace(/^\.?\//, "");
    if (!supplied.includes(name)) files[name] = body + "\n";
  }
  return files;
}

export interface KnownFacts { emails: string[]; phones: string[]; text: string }
const digits = (s: string) => s.replace(/\D/g, "");

/**
 * Checks a finished site without any model: does it load, do its links and
 * images exist, is it usable, and does it only state contact details the
 * customer gave us. An empty list means it passed.
 */
export function checkSite(files: SiteFiles, assets: string[], facts: KnownFacts): string[] {
  const issues: string[] = [];
  const names = new Set([...Object.keys(files), ...assets]);
  for (const f of Object.keys(files)) if (!TEXT_FILE.test(f)) issues.push(`File name not allowed: ${f}`);
  if (!files["index.html"]) return [...issues, "There is no index.html"];
  if (Object.values(files).join("").length > MAX_SITE_BYTES) issues.push("The site is too large");

  const local = (from: string, ref: string) => {
    const clean = ref.split(/[?#]/)[0]!.replace(/^\.\//, "");
    if (clean && !names.has(clean)) issues.push(`${from} refers to "${clean}", which does not exist`);
  };
  const css = (from: string, s: string) => {
    if (/@import/i.test(s)) issues.push(`${from}: do not use @import`);
    for (const m of s.matchAll(/url\(\s*['"]?([^'")]+)/gi)) {
      if (/^data:image\//i.test(m[1]!)) continue;
      if (/^(?:[a-z]+:)?\/\//i.test(m[1]!)) issues.push(`${from}: loads something from another website`);
      else if (!m[1]!.startsWith("#")) local(from, m[1]!);
    }
  };

  // Hiding the menu on phones is fine only when something can open it again.
  const styles = Object.entries(files).map(([n, b]) => (n.endsWith(".css") ? b : (b.match(/<style[\s\S]*?<\/style>/gi) ?? []).join(""))).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
  const canOpen = Object.keys(files).some((f) => f.endsWith(".js")) || /:checked|:target/.test(styles);
  const hidden = [...styles.matchAll(/([^{}]+)\{[^{}]*display\s*:\s*none/gi)].flatMap((m) => m[1]!.split(","))
    .some((sel) => /(?:^|[\s>.])(?:nav|menu)\b/i.test(sel) && !/toggle|button|btn|burger|icon/i.test(sel));
  if (hidden && !canOpen) issues.push("The menu is hidden on small screens with no way to open it. Keep every link visible, wrapping onto a second line if needed");

  const ids: Record<string, Set<string>> = {};
  for (const [f, s] of Object.entries(files)) {
    if (f.endsWith(".html")) ids[f] = new Set(cheerio.load(s)("[id]").map((_, e) => cheerio.load(s)(e).attr("id")!).get());
  }
  for (const [name, body] of Object.entries(files)) {
    if (name.endsWith(".css")) { css(name, body); continue; }
    if (name.endsWith(".js")) {
      if (/\b(?:fetch|XMLHttpRequest|WebSocket|eval|importScripts|sendBeacon)\b|document\.cookie/.test(body)) issues.push(`${name}: scripts may not contact other servers`);
      continue;
    }
    const $ = cheerio.load(body);
    if (!/^<!doctype html>/i.test(body.trim())) issues.push(`${name}: must start with <!doctype html>`);
    if (!/<\/html>\s*$/i.test(body)) issues.push(`${name}: the file is cut off before </html>`);
    if (!$("html").attr("lang")) issues.push(`${name}: <html> needs a lang attribute`);
    if ($("title").text().trim().length < 5) issues.push(`${name}: needs a real <title>`);
    if (($('meta[name="description"]').attr("content") ?? "").trim().length < 40) issues.push(`${name}: needs a meta description of at least 40 characters`);
    if (!/width=device-width/.test($('meta[name="viewport"]').attr("content") ?? "")) issues.push(`${name}: needs a mobile viewport tag`);
    if ($("h1").length !== 1) issues.push(`${name}: needs exactly one <h1>, found ${$("h1").length}`);
    if (!$("main").length) issues.push(`${name}: needs a <main> element`);
    $("img").each((_, e) => { if ($(e).attr("alt") === undefined) issues.push(`${name}: image ${$(e).attr("src")} needs alt text`); });
    $("input:not([type=hidden]):not([type=submit]),textarea,select").each((_, e) => {
      const id = $(e).attr("id");
      if (!$(e).attr("aria-label") && !$(e).closest("label").length && !(id && $("label").filter((_, l) => $(l).attr("for") === id).length)) {
        issues.push(`${name}: a form field has no label`);
      }
    });
    $("iframe,object,embed,base").each((_, e) => { issues.push(`${name}: <${(e as { name: string }).name}> is not allowed`); });
    $("[src]").each((_, e) => {
      const src = $(e).attr("src")!;
      if (/^data:image\//i.test(src)) return;
      if (/^(?:[a-z]+:)?\/\//i.test(src)) issues.push(`${name}: loads ${src} from another website`); else local(name, src);
    });
    $("link[href]").each((_, e) => {
      const href = $(e).attr("href")!;
      if ($(e).attr("rel") === "canonical") return;
      if (/^(?:[a-z]+:)?\/\//i.test(href)) issues.push(`${name}: loads ${href} from another website`); else local(name, href);
    });
    $("a[href]").each((_, e) => {
      const href = $(e).attr("href")!.trim();
      if (href === "#" || /^javascript:/i.test(href)) return void issues.push(`${name}: link "${$(e).text().trim().slice(0, 40)}" goes nowhere`);
      if (/^mailto:/i.test(href)) {
        const mail = decodeURIComponent(href.slice(7).split("?")[0]!).toLowerCase();
        if (!facts.emails.includes(mail)) issues.push(`${name}: ${mail} is not an email address the customer gave us`);
      } else if (/^tel:/i.test(href)) {
        if (!facts.phones.some((p) => p.endsWith(digits(href).slice(-8)))) issues.push(`${name}: ${href.slice(4)} is not a phone number the customer gave us`);
      } else if (!/^https?:/i.test(href)) {
        const [file, frag] = href.split("#");
        const target = file ? file.replace(/^\.\//, "") : name;
        if (file) local(name, file);
        if (frag && ids[target] && !ids[target].has(frag)) issues.push(`${name}: link to #${frag} has no matching section`);
      }
    });
    $("style").each((_, e) => css(name, $(e).text()));
    $("[style]").each((_, e) => css(name, $(e).attr("style")!));
    // Spaces between elements, or "…out.</p><a>hello@…" would read as one word.
    const page = $("body").clone();
    page.find("script,style").remove();
    page.find("*").before(" ").append(" ");
    const text = page.text();
    if (/lorem ipsum|\bTODO\b|\[(?:your|insert|business|phone|address|email)[^\]]*\]|example\.com/i.test(text)) issues.push(`${name}: has placeholder text`);
    for (const m of text.match(/[\w.+-]+@[\w-]+\.[\w.-]+\w/g) ?? []) {
      if (!facts.emails.includes(m.toLowerCase())) issues.push(`${name}: ${m} is not an email address the customer gave us`);
    }
  }
  return [...new Set(issues)];
}

export function knownFacts(...sources: string[]): KnownFacts {
  const text = sources.join("\n");
  return {
    text,
    emails: (text.match(/[\w.+-]+@[\w-]+\.[\w.-]+\w/g) ?? []).map((e) => e.toLowerCase()),
    phones: (text.match(/\+?\d[\d\s().-]{6,}\d/g) ?? []).map(digits).filter((d) => d.length >= 7),
  };
}
