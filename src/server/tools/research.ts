import "server-only";
import * as cheerio from "cheerio";
import { searchEnv } from "../env";
import { safeFetchText } from "./safe-fetch";

export interface Evidence { id: string; title: string; url: string; text: string; via: string }
type Found = Omit<Evidence, "id">;

const UA = { "user-agent": "BizMate/1.0" };
const clip = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);
const json = async (url: string | URL, init?: RequestInit) => {
  const r = await fetch(url, { ...init, headers: { ...UA, ...init?.headers }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.json();
};

export function pageText(html: string) {
  const $ = cheerio.load(html);
  $("script,style,noscript,svg,nav,footer,iframe").remove();
  return { title: clip($("title").first().text(), 160), text: clip($("body").text(), 5000) };
}

export async function readPage(url: string, via = "Website"): Promise<Found> {
  const page = await safeFetchText(url);
  const { title, text } = pageText(page.text);
  if (text.length < 80) throw new Error("There was no readable text on the page");
  return { title: title || page.url, url: page.url, text, via };
}

/** General web search. Needs a free Tavily key. */
export async function webSearch(query: string): Promise<Found[]> {
  const key = searchEnv.read().TAVILY_API_KEY;
  if (!key) return [];
  const r = (await json("https://api.tavily.com/search", {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ query, max_results: 5, search_depth: "basic" }),
  })) as { results?: { title: string; url: string; content: string }[] };
  return (r.results ?? []).map((x) => ({ title: clip(x.title, 160), url: x.url, text: clip(x.content, 1500), via: "Web search" }));
}

/** Background reading. Free, no key. */
export async function wikipedia(query: string): Promise<Found[]> {
  const u = new URL("https://en.wikipedia.org/w/api.php");
  u.search = new URLSearchParams({
    action: "query", format: "json", generator: "search", gsrsearch: query, gsrlimit: "2",
    prop: "extracts|info", exintro: "1", explaintext: "1", inprop: "url",
  }).toString();
  const r = (await json(u)) as { query?: { pages: Record<string, { title: string; fullurl: string; extract?: string }> } };
  return Object.values(r.query?.pages ?? {}).filter((p) => p.extract)
    .map((p) => ({ title: p.title, url: p.fullurl, text: clip(p.extract!, 1800), via: "Wikipedia" }));
}

/** Real businesses of the same kind nearby, from OpenStreetMap. Free, no key. */
export async function nearbyBusinesses(location: string, tag: string): Promise<Found[]> {
  const m = /^(amenity|shop|craft|office|leisure|tourism|healthcare)=([a-z_]{2,40})$/.exec(tag);
  if (!m || !location.trim()) return [];
  const g = new URL("https://nominatim.openstreetmap.org/search");
  g.search = new URLSearchParams({ q: location, format: "json", limit: "1" }).toString();
  const place = ((await json(g)) as { lat: string; lon: string; display_name: string }[])[0];
  if (!place) return [];
  const query = `[out:json][timeout:15];nwr["${m[1]}"="${m[2]}"]["name"](around:3000,${Number(place.lat)},${Number(place.lon)});out center 25;`;
  const r = (await json("https://overpass-api.de/api/interpreter", {
    method: "POST", body: new URLSearchParams({ data: query }),
  })) as { elements: { tags: Record<string, string> }[] };
  if (!r.elements.length) return [];
  const lines = r.elements.map(({ tags: t }) =>
    [t.name, t["addr:street"], t.website && `site ${t.website}`, t.opening_hours && `open ${t.opening_hours}`, t.cuisine]
      .filter(Boolean).join(", "));
  return [{
    title: `${m[2]!.replace(/_/g, " ")} businesses within 3 km of ${location}`,
    url: `https://www.openstreetmap.org/#map=14/${place.lat}/${place.lon}`,
    text: clip(`Listed in OpenStreetMap (may be incomplete): ${lines.join("; ")}`, 3000), via: "OpenStreetMap",
  }];
}

/** Runs every lookup, keeps what worked, and reports what did not. */
export async function gather(jobs: { label: string; run: () => Promise<Found[]> }[]) {
  const settled = await Promise.allSettled(jobs.map((j) => j.run()));
  const seen = new Set<string>();
  const evidence: Evidence[] = [];
  const misses: string[] = [];
  settled.forEach((s, i) => {
    if (s.status === "rejected") {
      misses.push(`${jobs[i]!.label}: ${s.reason instanceof Error ? s.reason.message : "failed"}`);
      return;
    }
    for (const f of s.value) {
      if (seen.has(f.url) || evidence.length >= 24) continue;
      seen.add(f.url);
      evidence.push({ id: `S${evidence.length + 1}`, ...f });
    }
  });
  return { evidence, misses };
}
