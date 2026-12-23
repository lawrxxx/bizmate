import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import opentype from "opentype.js";
import { cleanSvg, readableOn } from "./svg";

/** Open-licensed fonts we can legally hand over with the finished files. */
export const FONTS = {
  archivo: { name: "Archivo", fallback: "Arial, sans-serif", mood: "sturdy, practical" },
  lora: { name: "Lora", fallback: "Georgia, serif", mood: "warm, literary" },
  "work-sans": { name: "Work Sans", fallback: "Arial, sans-serif", mood: "friendly, plain-spoken" },
  bitter: { name: "Bitter", fallback: "Georgia, serif", mood: "solid, crafted" },
  outfit: { name: "Outfit", fallback: "Arial, sans-serif", mood: "clean, geometric" },
} as const;
export type FontId = keyof typeof FONTS;

const fontPath = (id: FontId, weight: 400 | 700, ext: "woff" | "woff2") =>
  path.join(process.cwd(), "node_modules/@fontsource", id, "files", `${id}-latin-${weight}-normal.${ext}`);
export const fontFile = (id: FontId, weight: 400 | 700) => readFileSync(fontPath(id, weight, "woff2"));

const parsed = new Map<string, opentype.Font>();
function font(id: FontId, weight: 400 | 700) {
  const key = `${id}${weight}`;
  if (!parsed.has(key)) {
    const b = readFileSync(fontPath(id, weight, "woff"));
    parsed.set(key, opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer));
  }
  return parsed.get(key)!;
}

/** Text drawn as shapes, so files look the same everywhere without the font. */
function text(s: string, id: FontId, weight: 400 | 700, x: number, y: number, size: number, fill: string) {
  const f = font(id, weight);
  return { svg: `<path fill="${fill}" d="${f.getPath(s, x, y, size).toPathData(2)}"/>`, width: f.getAdvanceWidth(s, size) };
}

function wrap(s: string, id: FontId, weight: 400 | 700, size: number, max: number, maxLines: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of s.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && font(id, weight).getAdvanceWidth(next, size) > max) { lines.push(line); line = word; } else line = next;
  }
  lines.push(line);
  return lines.length > maxLines ? null : lines;
}

function fit(s: string, id: FontId, weight: 400 | 700, size: number, max: number, maxLines: number) {
  for (let z = size; z > 14; z -= 2) {
    const lines = wrap(s, id, weight, z, max, maxLines);
    if (lines && lines.every((l) => font(id, weight).getAdvanceWidth(l, z) <= max)) return { lines, size: z };
  }
  return { lines: [s], size: 14 };
}

const doc = (w: number, h: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`;

/** Places a cleaned drawing into a box, scaled to fit. */
function place(svg: string, x: number, y: number, w: number, h: number) {
  const { inner, viewBox: [vx, vy, vw, vh] } = cleanSvg(svg);
  const k = Math.min(w / vw, h / vh);
  return `<g transform="translate(${x + (w - vw * k) / 2} ${y + (h - vh * k) / 2}) scale(${k}) translate(${-vx} ${-vy})">${inner}</g>`;
}

export const toPng = (svg: string, width: number) =>
  Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: width }, font: { loadSystemFonts: false } }).render().asPng());

export interface BrandInput {
  name: string; markSvg: string; illustrationSvg: string; headline: string; subline: string;
  palette: { ink: string; paper: string; primary: string; accent: string; soft: string };
  headingFont: FontId; bodyFont: FontId;
}

export function renderBrand(b: BrandInput) {
  const mark = cleanSvg(b.markSvg);
  const markSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${mark.viewBox.join(" ")}">${mark.inner}</svg>`;
  const word = text(b.name, b.headingFont, 700, 260, 138, 92, b.palette.ink);
  const logo = doc(Math.ceil(300 + word.width), 220, place(b.markSvg, 30, 20, 180, 180) + word.svg);
  const ill = cleanSvg(b.illustrationSvg);
  const illustration = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${ill.viewBox.join(" ")}">${ill.inner}</svg>`;

  const on = readableOn(b.palette.primary);
  const head = fit(b.headline, b.headingFont, 700, 76, 600, 4);
  const sub = fit(b.subline, b.bodyFont, 400, 30, 580, 3);
  let y = 210;
  const parts = [`<rect width="1200" height="630" fill="${b.palette.primary}"/><rect x="740" width="460" height="630" fill="${b.palette.soft}"/>`,
    place(b.illustrationSvg, 770, 65, 400, 500)];
  parts.push(text(b.name, b.headingFont, 700, 70, 110, 32, on).svg);
  for (const l of head.lines) { parts.push(text(l, b.headingFont, 700, 70, y, head.size, on).svg); y += head.size * 1.12; }
  y += 14;
  for (const l of sub.lines) { parts.push(text(l, b.bodyFont, 400, 70, y, sub.size, on).svg); y += sub.size * 1.35; }
  const social = doc(1200, 630, parts.join(""));

  const p = b.palette;
  const swatches = (Object.entries(p) as [string, string][]).map(([k, hex], i) => {
    const x = 60 + i * 220;
    return `<rect x="${x}" y="330" width="200" height="150" fill="${hex}" stroke="#d5d5d5"/>` +
      text(k[0]!.toUpperCase() + k.slice(1), b.bodyFont, 700, x, 512, 20, "#111111").svg +
      text(hex.toUpperCase(), b.bodyFont, 400, x, 538, 18, "#444444").svg;
  }).join("");
  const sheet = doc(1200, 800, `<rect width="1200" height="800" fill="#ffffff"/>` + place(logo, 60, 50, 640, 180) +
    text("Colours", b.headingFont, 700, 60, 300, 26, "#111111").svg + swatches +
    text("Fonts", b.headingFont, 700, 60, 620, 26, "#111111").svg +
    text(`${FONTS[b.headingFont].name} for headings`, b.headingFont, 700, 60, 680, 40, "#111111").svg +
    text(`${FONTS[b.bodyFont].name} for everything else`, b.bodyFont, 400, 60, 734, 30, "#111111").svg);

  return {
    markSvg, logoSvg: logo, illustrationSvg: illustration,
    logoPng: toPng(logo, 1600), socialPng: toPng(social, 1200), sheetPng: toPng(sheet, 1600),
  };
}
