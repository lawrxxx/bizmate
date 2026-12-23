import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { maybe, must, serviceDb } from "../db";
import { UserError } from "../errors";
import { b64, fromB64, site } from "./webauthn";

export interface Challenge<T> { id: string; challenge: string; user_id: string | null; session_id: string | null; data: T }
export const MINUTES = 5;
const COOKIE = "bizmate-try";

/** Ties a challenge to the browser that asked, so an answer can't be carried in from another one. */
async function browserHash(create: boolean): Promise<string> {
  const jar = await cookies();
  let v = jar.get(COOKIE)?.value;
  if (!v && create) {
    v = randomBytes(32).toString("base64url");
    jar.set(COOKIE, v, { httpOnly: true, secure: site().origin.startsWith("https:"), sameSite: "strict", path: "/" });
  }
  return createHash("sha256").update(v ?? "none").digest("hex");
}

export async function issue(purpose: string, o: {
  data?: object; userId?: string; sessionId?: string; bytes?: Uint8Array; minutes?: number;
}): Promise<{ id: string; bytes: Uint8Array }> {
  const bytes = o.bytes ?? new Uint8Array(randomBytes(32));
  const row = (await must(serviceDb().from("challenges").insert({
    purpose, challenge: b64(bytes), browser_hash: await browserHash(true), user_id: o.userId ?? null, session_id: o.sessionId ?? null,
    data: o.data ?? {}, expires_at: new Date(Date.now() + (o.minutes ?? MINUTES) * 60_000).toISOString(),
  }).select("id").single())) as { id: string };
  return { id: row.id, bytes };
}

const STALE = "That took a little too long, or was already used. Please try again.";

/** Uses a challenge up. Whatever happens next, it can't be answered a second time. */
export async function take<T>(id: string, purpose: string, sessionId?: string): Promise<Challenge<T>> {
  const rows = (await must(serviceDb().rpc("take_challenge", {
    p_id: id, p_purpose: purpose, p_browser_hash: await browserHash(false), p_session: sessionId ?? null,
  }))) as Challenge<T>[];
  if (!rows[0]) throw new UserError(STALE);
  return rows[0];
}

/** Looks without using it up, for codes that people may mistype. */
export async function peek<T>(id: string, purpose: string, sessionId?: string): Promise<Challenge<T>> {
  let q = serviceDb().from("challenges").select("*").eq("id", id).eq("purpose", purpose).eq("browser_hash", await browserHash(false))
    .is("used_at", null).gt("expires_at", new Date().toISOString());
  q = sessionId ? q.eq("session_id", sessionId) : q.is("session_id", null);
  const row = (await maybe(q.maybeSingle())) as Challenge<T> | null;
  if (!row) throw new UserError(STALE);
  return row;
}
export { fromB64 };
