import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { appEnv } from "./env";

const sign = (s: string) => createHmac("sha256", appEnv.read().CRON_SECRET).update(`preview:${s}`).digest("base64url");

/**
 * Previews run in a sealed-off frame that cannot send the person's sign-in, so
 * the address itself carries permission, for one website and one hour.
 */
export function previewToken(folder: string, now = Date.now()) {
  // Rounded up so the address stays the same between page refreshes.
  const expires = (Math.floor(now / 3600_000) + 2) * 3600_000;
  const body = Buffer.from(`${expires}:${folder}`).toString("base64url");
  return `${body}.${sign(body)}`;
}
export function readPreviewToken(token: string, now = Date.now()): string | null {
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const want = Buffer.from(sign(body)), got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const s = Buffer.from(body, "base64url").toString();
  const i = s.indexOf(":");
  return Number(s.slice(0, i)) > now ? s.slice(i + 1) : null;
}
