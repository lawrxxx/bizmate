import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { extractJson } from "@/server/agents/llm";
import { citedSources, verifyResearch } from "@/server/agents/research";
import { checkPage } from "@/server/finance/page-check";
import { previewToken, readPreviewToken } from "@/server/preview";
import { decryptSecret, encryptSecret } from "@/server/stellar/crypto";
import { renderBrand } from "@/server/tools/brand-render";
import { BlockedUrlError, isPublicAddress, safeFetchText } from "@/server/tools/safe-fetch";
import { checkSite, knownFacts, parseFiles } from "@/server/tools/site-check";
import { cleanSvg, contrast, ensureContrast } from "@/server/tools/svg";
import { sniff } from "@/server/upload";

describe("fetching pages", () => {
  it.each(["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::"])(
    "%s is private", (ip) => expect(isPublicAddress(ip)).toBe(false));
  it.each(["8.8.8.8", "2606:4700::1111"])("%s is public", (ip) => expect(isPublicAddress(ip)).toBe(true));
  it.each(["http://localhost/", "http://169.254.169.254/latest", "http://[::1]/", "http://2130706433/", "https://user:pw@1.1.1.1/", "https://1.1.1.1:8080/"])(
    "refuses %s", (u) => expect(safeFetchText(u)).rejects.toBeInstanceOf(BlockedUrlError));
});

describe("drawings", () => {
  it("drops anything that could run or load", () => {
    const { inner } = cleanSvg(`<svg viewBox="0 0 10 10" onload="x()"><script>alert(1)</script><style>*{}</style><image href="https://e.vil/a.png"/><a href="javascript:x"><rect width="1" height="1"/></a><foreignObject><b>hi</b></foreignObject><rect width="5" height="5" fill="url(https://e.vil)" onclick="x()" style="fill:red"/><circle r="2" fill="url(#g)"/></svg>`);
    expect(inner).not.toMatch(/script|style|image|href|onclick|foreignObject|e\.vil/i);
    expect(inner).toContain('fill="url(#g)"');
  });
  it("refuses empty drawings", () => expect(() => cleanSvg('<svg viewBox="0 0 1 1"/>')).toThrow());
  it("repairs weak contrast", () => {
    const c = ensureContrast("#f0c060", "#ffffff", 4.5);
    expect(contrast(c, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
  it("renders real PNG files", () => {
    const svg = '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#123456"/></svg>';
    const r = renderBrand({ name: "Älder & Co", markSvg: svg, illustrationSvg: svg, headline: "Bread worth waking up for", subline: "Open early", palette: { ink: "#111111", paper: "#ffffff", primary: "#224433", accent: "#cc5500", soft: "#eeeeee" }, headingFont: "bitter", bodyFont: "work-sans" });
    for (const p of [r.logoPng, r.socialPng, r.sheetPng]) expect(sniff(p)?.mime).toBe("image/png");
  });
});

describe("website checks", () => {
  const page = (body: string, head = "") => `<!doctype html><html lang="en"><head><title>Alder Bakery</title><meta name="description" content="A bakery on Alder Street baking bread every morning."><meta name="viewport" content="width=device-width">${head}</head><body><main><h1>Hi</h1>${body}</main></body></html>`;
  const facts = knownFacts("Email: hello@alder.test\nPhone: +44 20 7946 0123");
  it("passes a sound page", () => {
    expect(checkSite({ "index.html": page('<img src="logo.svg" alt="Logo"><a href="#x">Go</a><section id="x"></section><a href="tel:+442079460123">Call</a><a href="mailto:hello@alder.test">Write</a>') }, ["logo.svg"], facts)).toEqual([]);
  });
  it.each([
    ["missing file", '<img src="nope.png" alt="">', /does not exist/], ["remote script", '<script src="https://cdn.x/y.js"></script>', /another website/],
    ["made-up email", '<a href="mailto:info@made-up.com">x</a>', /not an email/], ["made-up phone", '<a href="tel:5550001111">x</a>', /not a phone/],
    ["dead link", '<a href="#">x</a>', /goes nowhere/], ["dead section", '<a href="#zzz">x</a>', /no matching section/], ["placeholder", "<p>Lorem ipsum</p>", /placeholder/],
    ["two h1", "<h1>Again</h1>", /exactly one/], ["unlabelled field", '<input name="a">', /no label/], ["embedded page", '<iframe src="logo.svg"></iframe>', /not allowed/],
  ])("catches: %s", (_n, body, msg) => expect(checkSite({ "index.html": page(body) }, ["logo.svg"], facts).join("\n")).toMatch(msg));
  it("reads text in neighbouring elements as separate words", () => expect(checkSite({ "index.html": page('<p>Find us out.</p><a href="mailto:hello@alder.test">hello@alder.test</a>') }, [], facts)).toEqual([]));
  it("catches a menu that phones can't open", () => {
    const site = (css: string, more = {}) => checkSite({ "index.html": page(""), "styles.css": css, ...more }, [], facts).join("\n");
    const hidden = "@media (max-width: 850px) { nav ul { display: none; /* simpler */ } }";
    expect(site(hidden)).toMatch(/menu is hidden/);
    expect(site("@media (max-width: 40em) { .site .menu { gap: 1rem; display:none } }")).toMatch(/menu is hidden/);
    expect(site(hidden, { "script.js": "document.querySelector('button').onclick = () => {}" })).toBe("");
    expect(site(".nav-toggle { display: none } nav ul { display: flex }")).toBe("");
  });
  it("catches a page that was cut off", () => expect(checkSite({ "index.html": page("").slice(0, -20) }, [], facts).join()).toMatch(/cut off/));
  it("reads the file format, with or without code fences", () => {
    expect(parseFiles("Sure!\n=== FILE index.html ===\n```html\n<p>1</p>\n```\n=== FILE styles.css ===\na{}\n")).toEqual({ "index.html": "<p>1</p>\n", "styles.css": "a{}\n" });
  });
  it("drops its own copies of files we supply", () => {
    const answer = "=== FILE index.html ===\n<p>1</p>\n=== FILE ./logo.svg ===\n<svg/>\n=== FILE odd.svg ===\n<svg/>\n";
    expect(Object.keys(parseFiles(answer, ["logo.svg"]))).toEqual(["index.html", "odd.svg"]);
  });
  it("page check finds real problems", () => {
    const r = checkPage(page('<h2>A</h2><h4>B</h4><a href="x">click here</a>'), "");
    expect(r.issues.map((i) => i.title)).toEqual(expect.arrayContaining(["Heading level skipped", "Unclear link", "No navigation", "No phone layout"]));
  });
});

describe("research honesty", () => {
  const ev = [{ id: "S1", title: "Map", url: "u", text: "Bakeries nearby: Orchard Bread, Mill Lane", via: "Map" }];
  const r = (name: string, sources: string[]) => ({ summary: "", customers: [], market: [], opportunities: [], not_found: [], competitors: [{ name, note: "", sources }] });
  it("accepts a rival named in its source", () => expect(verifyResearch(r("Orchard Bread", ["S1"]), ev)).toEqual([]));
  it("rejects an invented rival or source", () => {
    expect(verifyResearch(r("Fake Bakery", ["S1"]), ev)[0]).toMatch(/not named/);
    expect(verifyResearch(r("Orchard Bread", ["S9"]), ev).join()).toMatch(/does not exist/);
  });
  it("lists only the sources the report used", () => {
    const more = [...ev, { ...ev[0]!, id: "S2", title: "Off topic" }];
    expect(citedSources(r("Orchard Bread", ["S1"]), more).map((e) => e.id)).toEqual(["S1"]);
    expect(citedSources({ customers: [], market: [], competitors: [] }, more)).toEqual([]);
  });
});

describe("secrets and tokens", () => {
  beforeAll(() => { process.env.APP_URL = "http://localhost:3000"; process.env.CRON_SECRET = "x".repeat(32); });
  it("keys only open for the right business", () => {
    const k = randomBytes(32).toString("hex"), c = encryptSecret("SECRET", k, "biz-a");
    expect(c).not.toContain("SECRET");
    expect(decryptSecret(c, k, "biz-a")).toBe("SECRET");
    expect(() => decryptSecret(c, k, "biz-b")).toThrow();
    expect(() => decryptSecret(c, randomBytes(32).toString("hex"), "biz-a")).toThrow();
  });
  it("preview links expire and cannot be edited", () => {
    const t = previewToken("a/b/c/site");
    expect(readPreviewToken(t)).toBe("a/b/c/site");
    expect(readPreviewToken(t, Date.now() + 3 * 3600_000)).toBeNull();
    const [, mac] = t.split(".");
    expect(readPreviewToken(`${Buffer.from("9999999999999:other/site").toString("base64url")}.${mac}`)).toBeNull();
  });
  it("uploads go by content, not name", () => {
    expect(sniff(Buffer.from("<svg onload=x>"))).toBeNull();
    expect(sniff(Buffer.from("%PDF-1.7"))?.ext).toBe("pdf");
  });
  it("pulls JSON out of chatty answers", () => {
    expect(extractJson('<think>{"no":1}</think>Here:\n```json\n{"a":{"b":2}}\n```')).toEqual({ a: { b: 2 } });
    expect(() => extractJson("sorry")).toThrow();
  });
});
