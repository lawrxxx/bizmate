/**
 * TEST ONLY. A stand-in for a model, speaking the OpenAI chat format, with
 * prepared answers for one bakery. It lets the browser test drive the real
 * app, database, contract and payments without a model key. The app itself
 * has no fallback to this: with no model set up, it will not take work.
 */
import { createServer } from "node:http";

const plan = {
  can_do: true, why_not: "", title: "Website for Alder Bakery", services: ["website"],
  summary: "We'll look into your local market, write the words, design a logo and look, and build you a website that shows people what you bake and how to find you.",
  deliverables: ["A research report on your market", "A logo, colours and a social banner", "Website words you can edit", "A finished website, ready to put online"],
  assumptions: ["You'll put the site online yourself. We include simple steps."],
  briefs: { research: "Look at bakeries near the customer and what people want.", content: "Write a warm one-page site.", design: "A mark drawn from bread, sturdy and warm.", website: "One page, easy on a phone." },
};
const research = {
  summary: "Alder Bakery serves its neighbourhood with bread baked on site. Based on what you told us, the clearest opening is to make opening the door easy: show what is baked, where you are and how to get in touch.",
  customers: [{ text: "Likely people who live or work close by and pass on foot.", sources: [] }], competitors: [], market: [{ text: "We think freshness and routine matter more than range for a small bakery.", sources: [] }],
  opportunities: ["Show the bread first, with one clear picture of what you do.", "Put contact details where a thumb can reach them."], not_found: ["Prices and hours of nearby bakeries."],
};
const copy = {
  voice: "Plain and warm. Like someone talking over the counter.", page_title: "Alder Bakery, bread baked in Leith", page_description: "A small bakery in Leith baking sourdough, rolls and buns by hand each morning.",
  headline: "Bread, baked round the corner", subheadline: "We bake sourdough, rolls and buns by hand in Leith. Come in while it's warm.", main_button: "Find us",
  sections: [
    { id: "bread", heading: "What we bake", body: "Everything starts with flour, water, salt and time. We bake through the morning, so there is usually something just out of the oven.", points: [{ title: "Sourdough", text: "Slow-risen, with a proper crust." }, { title: "Morning rolls", text: "Soft inside, floury on top." }, { title: "Buns", text: "Sticky, spiced and gone by lunch." }] },
    { id: "story", heading: "Two ovens and an early start", body: "Alder Bakery is a small family bakery. We make what we like to eat and sell it over the counter to people we mostly know by name.", points: [] },
    { id: "orders", heading: "Need a few more?", body: "If you're feeding a crowd, get in touch the day before and we'll put your bread aside.", points: [] },
  ],
  questions: [{ q: "Can I order ahead?", a: "Yes. Get in touch the day before and we'll keep it for you." }], closing: { heading: "Come and say hello", text: "The door's open and the bread is out." },
};
const mark = '<svg viewBox="0 0 100 100"><path d="M12 62C12 36 30 22 50 22s38 14 38 40c0 8-5 14-13 14H25c-8 0-13-6-13-14Z" fill="#7a3b12"/><path d="M34 34l-8 24M52 30l-8 28M70 34l-8 24" stroke="#fff4dc" stroke-width="6" stroke-linecap="round" fill="none"/></svg>';
const loaf = (x: number, y: number, k: number, c: string) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M12 62C12 36 30 22 50 22s38 14 38 40c0 8-5 14-13 14H25c-8 0-13-6-13-14Z" fill="${c}"/><path d="M34 34l-8 24M52 30l-8 28M70 34l-8 24" stroke="#fff4dc" stroke-width="5" stroke-linecap="round" fill="none"/></g>`;
const design = {
  idea: "A loaf with three cuts across the top, the same three strokes a baker makes before the oven. Dark crust brown with butter yellow keeps it warm without looking old-fashioned.",
  palette: { ink: "#2a1a10", paper: "#fffaf0", primary: "#7a3b12", accent: "#e0a21b", soft: "#f3dfb8" }, heading_font: "bitter", body_font: "work-sans", mark_svg: mark,
  illustration_svg: `<svg viewBox="0 0 800 1000"><rect width="800" height="1000" fill="#f3dfb8"/><rect y="300" width="800" height="26" fill="#7a3b12"/><rect y="620" width="800" height="26" fill="#7a3b12"/><rect y="940" width="800" height="60" fill="#7a3b12"/>${loaf(20, 70, 3.1, "#a65a22")}${loaf(330, 40, 3.5, "#8b4517")}${loaf(-60, 380, 3.3, "#c47a34")}${loaf(270, 390, 3.1, "#a65a22")}${loaf(560, 400, 3, "#8b4517")}${loaf(60, 670, 3.6, "#8b4517")}${loaf(430, 690, 3.4, "#c47a34")}</svg>`,
  illustration_alt: "Loaves of bread stacked on bakery shelves", social_headline: "Bread, baked round the corner", social_subline: "Sourdough, rolls and buns, made by hand in Leith",
};
const css = `:root{--ink:#2a1a10;--paper:#fffaf0;--main:#7a3b12;--soft:#f3dfb8;--gold:#e0a21b}*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--paper);color:var(--ink);font:400 1.125rem/1.6 "Work Sans",Arial,sans-serif}h1,h2,h3{font-family:Bitter,Georgia,serif;line-height:1.1;margin:0}a{color:inherit}:focus-visible{outline:3px solid var(--gold);outline-offset:3px}header{display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:1rem 5vw;flex-wrap:wrap}header img{height:56px;width:auto}nav a{display:inline-block;padding:.7rem .6rem;font-weight:700}.hero{display:grid;grid-template-columns:1.1fr 1fr;min-height:78vh}.hero div{padding:8vw 5vw;align-self:center}.hero h1{font-size:clamp(2.6rem,6vw,5rem)}.hero img{width:100%;height:100%;object-fit:cover}.button{display:inline-block;background:var(--main);color:#fff;padding:.9rem 1.6rem;font-weight:700;text-decoration:none;margin-top:1rem}section{padding:6rem 5vw}h2{font-size:clamp(2rem,4vw,3.2rem);max-width:16ch}dl{border-top:3px solid var(--main);margin:2rem 0 0}dl div{display:grid;grid-template-columns:14rem 1fr;padding:1.2rem 0;border-bottom:1px solid var(--soft)}dt{font:700 1.4rem Bitter,serif}dd{margin:0}#story{background:var(--main);color:#fff}p{max-width:60ch}#contact{background:var(--soft)}footer{padding:2rem 5vw}@media(max-width:700px){.hero{grid-template-columns:1fr}dl div{grid-template-columns:1fr}section{padding:4rem 5vw}}@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}`;
const page = (head: string, broken: boolean) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${copy.page_title}</title><meta name="description" content="${copy.page_description}"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="symbol.svg"><link rel="stylesheet" href="fonts.css"><link rel="stylesheet" href="styles.css"></head>
<body><header><a href="#top"><img src="logo.svg" alt="Alder Bakery"></a><nav><a href="#bread">What we bake</a><a href="#story">Our story</a><a href="#contact">Find us</a></nav></header>
<main id="top"><div class="hero"><div><h1>${head}</h1><p>${copy.subheadline}</p><a class="button" href="#contact">${copy.main_button}</a></div><img src="${broken ? "bread-photo.jpg" : "illustration.svg"}" alt="${design.illustration_alt}"></div>
<section id="bread"><h2>What we bake</h2><p>${copy.sections[0]!.body}</p><dl>${copy.sections[0]!.points.map((p) => `<div><dt>${p.title}</dt><dd>${p.text}</dd></div>`).join("")}</dl></section>
<section id="story"><h2>${copy.sections[1]!.heading}</h2><p>${copy.sections[1]!.body}</p></section><section id="orders"><h2>${copy.sections[2]!.heading}</h2><p>${copy.sections[2]!.body}</p></section>
<section id="contact"><h2>${copy.closing.heading}</h2><p>${copy.closing.text}</p><p><a href="mailto:hello@alderbakery.example">hello@alderbakery.example</a></p></section></main>
<footer><p>Alder Bakery, Leith</p></footer></body></html>`;
const site = (head: string, broken = false) => `=== FILE index.html ===\n${page(head, broken)}\n=== FILE styles.css ===\n${css}\n`;

function answer(all: string): string {
  if (all.includes("You are the finance lead")) return JSON.stringify({ decision: "approve", reason: "A small, one-time check that helps this job and fits the budget." });
  if (all.includes("Change request:")) return JSON.stringify({ changes: [{ service: "website", instruction: "Change the headline to: Warm bread every morning" }] });
  if (all.includes("You turn a customer's request")) return JSON.stringify(/make me rich/i.test(all) ? { ...plan, can_do: false, why_not: "Sorry, this isn't something we can help with." } : plan);
  if (all.includes("Decide what to look up")) return JSON.stringify({ web_queries: ["bakeries in Leith"], background_topics: [], osm_tag: "", place: "" });
  if (all.includes("Write the research report")) return JSON.stringify(research);
  if (all.includes("You are the content strategist")) return JSON.stringify(copy);
  if (all.includes("You are the graphic designer")) return "Here you go:\n```json\n" + JSON.stringify(design) + "\n```";
  if (all.includes("This website has problems")) return site(copy.headline);
  if (all.includes("Change it as follows")) return site("Warm bread every morning");
  // The first build has a missing picture, so the check-and-fix loop is really used.
  if (all.includes("Build the website")) return site(copy.headline, true);
  return "{}";
}

createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c)).on("end", () => {
    const { messages, model } = JSON.parse(body || "{}") as { model: string; messages: { content: string | { text: string }[] }[] };
    const all = (messages ?? []).map((m) => (typeof m.content === "string" ? m.content : m.content.map((c) => c.text).join())).join("\n");
    setTimeout(() => {
      res.setHeader("content-type", "application/json");
      const content = answer(all);
      res.end(JSON.stringify({ id: "x", object: "chat.completion", created: 1, model, choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content } }], usage: { prompt_tokens: Math.ceil(all.length / 4), completion_tokens: Math.ceil(content.length / 4), total_tokens: 1 } }));
    }, 600);
  });
}).listen(4010, () => console.log("test model on 4010"));
