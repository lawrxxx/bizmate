/**
 * TEST ONLY. A stand-in for a model, speaking the OpenAI chat format, with
 * prepared answers for one made-up restaurant. It lets the browser test drive the real
 * app, database, contract and payments without a model key. The app itself
 * has no fallback to this: with no model set up, it will not take work.
 */
import { createServer } from "node:http";

const plan = {
  can_do: true, why_not: "", title: "Website for Fennel Row", services: ["website"],
  summary: "We'll look into your local market, write the words, design a logo and look, and build you a website that shows people what you cook and how to find you.",
  deliverables: ["A research report on your market", "A logo, colours and a social banner", "Website words you can edit", "A finished website, ready to put online"],
  assumptions: ["You'll put the site online yourself. We include simple steps."],
  briefs: { research: "Look at restaurants near the customer and what diners want.", content: "Write a warm one-page site for an opening.", design: "A mark drawn from fennel, simple and fresh.", website: "One page, easy on a phone." },
};
const research = {
  summary: "Fennel Row is a new restaurant for its own neighbourhood. Based on what you told us, the clearest opening is to make a first visit easy: show the kind of food, say where you are, and give people one way to get in touch.",
  customers: [{ text: "Likely people who live close by and want somewhere good without a special occasion.", sources: [] }], competitors: [], market: [{ text: "We think a short menu that changes is easier to explain with the idea behind it than with a list of dishes.", sources: [] }],
  opportunities: ["Lead with the food and the season, in one clear picture.", "Put contact details where a thumb can reach them."], not_found: ["Menus and prices of nearby restaurants."],
};
const copy = {
  voice: "Plain and warm. Like someone showing you to your table.", page_title: "Fennel Row, a new restaurant in Leith", page_description: "A thirty-seat neighbourhood restaurant in Leith, cooking vegetables and fish with the season.",
  headline: "Dinner, a short walk away", subheadline: "A new thirty-seat restaurant in Leith, cooking vegetables and fish with the season. Opening soon.", main_button: "Find us",
  sections: [
    { id: "food", heading: "What we cook", body: "The menu is short and changes with the season, so what you eat depends on when you come. Vegetables get as much care as the fish.", points: [{ title: "Vegetables", text: "Roasted, raw and pickled, at the front of the plate." }, { title: "Fish", text: "Cooked simply over a high heat." }, { title: "Something sweet", text: "One or two puddings, made that day." }] },
    { id: "story", heading: "Thirty seats and an open kitchen", body: "Fennel Row is a small place by design. You can see us cook, we can see how you're getting on, and nobody has to shout across the room.", points: [] },
    { id: "groups", heading: "Coming with friends?", body: "We have thirty seats, so if you're bringing a group, get in touch first and we'll tell you what we can do.", points: [] },
  ],
  questions: [{ q: "Are you open yet?", a: "Not yet. Get in touch and we'll tell you when we are." }], closing: { heading: "Come and say hello", text: "Write to us and we'll let you know when the doors open." },
};
const mark = '<svg viewBox="0 0 100 100"><path d="M50 92C31 92 22 79 22 65c0-12 9-19 17-24 6-4 8-9 8-17h6c0 8 2 13 8 17 8 5 17 12 17 24 0 14-9 27-28 27Z" fill="#2f5d3a"/><path d="M50 30V8M46 32L30 10M54 32L70 10" stroke="#2f5d3a" stroke-width="6" stroke-linecap="round" fill="none"/><path d="M50 84V46M38 78c-3-9-1-17 4-24M62 78c3-9 1-17-4-24" stroke="#fbf8ee" stroke-width="4" stroke-linecap="round" fill="none"/></svg>';
const plate = (x: number, y: number, r: number, food: string) => `<circle cx="${x}" cy="${y + 10}" r="${r}" fill="#1f3f28"/><circle cx="${x}" cy="${y}" r="${r}" fill="#fbf8ee"/><circle cx="${x}" cy="${y}" r="${r * 0.7}" fill="#efe7cf"/>${food}`;
const fennel = (x: number, y: number, k: number) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M50 92C31 92 22 79 22 65c0-12 9-19 17-24 6-4 8-9 8-17h6c0 8 2 13 8 17 8 5 17 12 17 24 0 14-9 27-28 27Z" fill="#a9c48a"/><path d="M50 30V4M46 32L28 6M54 32L72 6" stroke="#5d8a4a" stroke-width="6" stroke-linecap="round" fill="none"/><path d="M50 84V46M38 78c-3-9-1-17 4-24M62 78c3-9 1-17-4-24" stroke="#fbf8ee" stroke-width="3" stroke-linecap="round" fill="none"/></g>`;
const design = {
  idea: "A fennel bulb drawn with three stalks and three lines, simple enough to paint on a window. Deep green and cream feel fresh, with a little orange for warmth.",
  palette: { ink: "#1c2a20", paper: "#fbf8ee", primary: "#2f5d3a", accent: "#d9742b", soft: "#dfe8cd" }, heading_font: "bitter", body_font: "work-sans", mark_svg: mark,
  illustration_svg: `<svg viewBox="0 0 800 1000"><rect width="800" height="1000" fill="#2f5d3a"/>${plate(250, 260, 215, fennel(120, 120, 2.6))}${plate(640, 520, 190, '<ellipse cx="630" cy="520" rx="112" ry="42" fill="#d9742b"/><path d="M730 520l52-38v76Z" fill="#d9742b"/><circle cx="560" cy="510" r="7" fill="#1c2a20"/><path d="M600 490c14 18 14 42 0 60M640 484c14 20 14 50 0 72" stroke="#fbf8ee" stroke-width="6" stroke-linecap="round" fill="none"/>')}${plate(230, 770, 175, '<circle cx="190" cy="740" r="40" fill="#d9742b"/><circle cx="268" cy="752" r="34" fill="#e9b949"/><circle cx="224" cy="818" r="44" fill="#a9c48a"/>')}<path d="M470 700v250M450 700v70c0 26 40 26 40 0v-70" stroke="#efe7cf" stroke-width="12" stroke-linecap="round" fill="none"/></svg>`,
  illustration_alt: "Three plates of vegetables and fish on a green table, seen from above", social_headline: "Dinner, a short walk away", social_subline: "Vegetables and fish with the season, opening soon in Leith",
};
const css = `:root{--ink:#1c2a20;--paper:#fbf8ee;--main:#2f5d3a;--soft:#dfe8cd;--gold:#d9742b}*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--paper);color:var(--ink);font:400 1.125rem/1.6 "Work Sans",Arial,sans-serif}h1,h2,h3{font-family:Bitter,Georgia,serif;line-height:1.1;margin:0}a{color:inherit}:focus-visible{outline:3px solid var(--gold);outline-offset:3px}header{display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:1rem 5vw;flex-wrap:wrap}header img{height:56px;width:auto}nav a{display:inline-block;padding:.7rem .6rem;font-weight:700}.hero{display:grid;grid-template-columns:1.1fr 1fr;min-height:78vh}.hero div{padding:8vw 5vw;align-self:center}.hero h1{font-size:clamp(2.6rem,6vw,5rem)}.hero img{width:100%;height:100%;object-fit:cover}.button{display:inline-block;background:var(--main);color:#fff;padding:.9rem 1.6rem;font-weight:700;text-decoration:none;margin-top:1rem}section{padding:6rem 5vw}h2{font-size:clamp(2rem,4vw,3.2rem);max-width:16ch}dl{border-top:3px solid var(--main);margin:2rem 0 0}dl div{display:grid;grid-template-columns:14rem 1fr;padding:1.2rem 0;border-bottom:1px solid var(--soft)}dt{font:700 1.4rem Bitter,serif}dd{margin:0}#story{background:var(--main);color:#fff}p{max-width:60ch}#contact{background:var(--soft)}footer{padding:2rem 5vw}@media(max-width:700px){.hero{grid-template-columns:1fr}dl div{grid-template-columns:1fr}section{padding:4rem 5vw}}@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}`;
const page = (head: string, broken: boolean) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${copy.page_title}</title><meta name="description" content="${copy.page_description}"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="symbol.svg"><link rel="stylesheet" href="fonts.css"><link rel="stylesheet" href="styles.css"></head>
<body><header><a href="#top"><img src="logo.svg" alt="Fennel Row"></a><nav><a href="#food">What we cook</a><a href="#story">Our story</a><a href="#contact">Find us</a></nav></header>
<main id="top"><div class="hero"><div><h1>${head}</h1><p>${copy.subheadline}</p><a class="button" href="#contact">${copy.main_button}</a></div><img src="${broken ? "plate-photo.jpg" : "illustration.svg"}" alt="${design.illustration_alt}"></div>
<section id="food"><h2>What we cook</h2><p>${copy.sections[0]!.body}</p><dl>${copy.sections[0]!.points.map((p) => `<div><dt>${p.title}</dt><dd>${p.text}</dd></div>`).join("")}</dl></section>
<section id="story"><h2>${copy.sections[1]!.heading}</h2><p>${copy.sections[1]!.body}</p></section><section id="groups"><h2>${copy.sections[2]!.heading}</h2><p>${copy.sections[2]!.body}</p></section>
<section id="contact"><h2>${copy.closing.heading}</h2><p>${copy.closing.text}</p><p><a href="mailto:hello@fennelrow.example">hello@fennelrow.example</a></p></section></main>
<footer><p>Fennel Row, Leith</p></footer></body></html>`;
const site = (head: string, broken = false) => `=== FILE index.html ===\n${page(head, broken)}\n=== FILE styles.css ===\n${css}\n`;

function answer(all: string): string {
  if (all.includes("You are the finance lead")) return JSON.stringify({ decision: "approve", reason: "A small, one-time check that helps this job and fits the budget." });
  if (all.includes("Change request:")) return JSON.stringify({ changes: [{ service: "website", instruction: "Change the headline to: Your table is nearly ready" }] });
  if (all.includes("You turn a customer's request")) return JSON.stringify(/make me rich/i.test(all) ? { ...plan, can_do: false, why_not: "Sorry, this isn't something we can help with." } : plan);
  if (all.includes("Decide what to look up")) return JSON.stringify({ web_queries: ["restaurants in Leith"], background_topics: [], osm_tag: "", place: "" });
  if (all.includes("Write the research report")) return JSON.stringify(research);
  if (all.includes("You are the content strategist")) return JSON.stringify(copy);
  if (all.includes("You are the graphic designer")) return "Here you go:\n```json\n" + JSON.stringify(design) + "\n```";
  if (all.includes("This website has problems")) return site(copy.headline);
  if (all.includes("Change it as follows")) return site("Your table is nearly ready");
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
