import * as cheerio from "cheerio";

const TAGS = new Set(["svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "defs",
  "lineargradient", "radialgradient", "stop", "clippath", "mask", "title"]);
const ATTRS = new Set(["d", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "width", "height", "points",
  "fill", "fill-rule", "clip-rule", "fill-opacity", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin",
  "stroke-dasharray", "stroke-opacity", "stroke-miterlimit", "opacity", "transform", "id", "offset", "stop-color",
  "stop-opacity", "gradientunits", "gradienttransform", "clip-path", "mask", "viewbox"]);
const SAFE_VALUE = /^(?!.*(?:javascript:|data:|https?:|&#|<|>|"|expression))[\s\S]*$/i;

/**
 * Keeps only plain drawing shapes. Scripts, styles, links, embedded images and
 * event handlers are dropped, not escaped. Returns the inner drawing.
 */
export function cleanSvg(input: string, maxShapes = 500): { inner: string; viewBox: [number, number, number, number]; shapes: number } {
  if (input.length > 120_000) throw new Error("The drawing is too large");
  const $ = cheerio.load(input, { xml: true });
  const root = $("svg").first();
  if (!root.length) throw new Error("There is no <svg> element");
  root.find("*").each((_, el) => {
    if (el.type !== "tag" || !TAGS.has(el.name.toLowerCase())) $(el).remove();
  });
  root.find("*").contents().filter((_, n) => n.type === "comment" || n.type === "cdata" || n.type === "directive").remove();
  root.find("*").addBack().each((_, el) => {
    if (!("attribs" in el)) return;
    for (const [k, v] of Object.entries(el.attribs)) {
      const url = /url\(([^)]*)\)/i.exec(v);
      if (!ATTRS.has(k.toLowerCase()) || !SAFE_VALUE.test(v) || (url && !/^#[\w-]+$/.test(url[1]!.trim()))) $(el).removeAttr(k);
    }
  });
  const vb = (root.attr("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const w = parseFloat(root.attr("width") ?? ""), h = parseFloat(root.attr("height") ?? "");
  const viewBox = (vb.length === 4 && vb.every(Number.isFinite) && vb[2]! > 0 && vb[3]! > 0 ? vb
    : w > 0 && h > 0 ? [0, 0, w, h] : null) as [number, number, number, number] | null;
  if (!viewBox) throw new Error("The drawing has no viewBox");
  const shapes = root.find("path,rect,circle,ellipse,line,polyline,polygon").length;
  if (!shapes) throw new Error("The drawing is empty");
  if (shapes > maxShapes) throw new Error("The drawing has too many shapes");
  return { inner: root.html()!.trim(), viewBox, shapes };
}

function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}
export const readableOn = (bg: string) => (contrast(bg, "#ffffff") >= contrast(bg, "#111111") ? "#ffffff" : "#111111");

/** Darkens or lightens a colour step by step until it is readable on `bg`. */
export function ensureContrast(fg: string, bg: string, min: number) {
  const target = readableOn(bg) === "#ffffff" ? 255 : 0;
  let c = fg;
  for (let i = 0; i < 20 && contrast(c, bg) < min; i++) {
    c = "#" + [1, 3, 5].map((k) => Math.round(parseInt(c.slice(k, k + 2), 16) * 0.88 + target * 0.12)
      .toString(16).padStart(2, "0")).join("");
  }
  return contrast(c, bg) >= min ? c : readableOn(bg);
}
