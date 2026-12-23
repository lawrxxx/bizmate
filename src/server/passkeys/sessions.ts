import "server-only";
import { createClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { maybe, must, serviceDb, userDb } from "../db";
import { supabaseEnv } from "../env";
import { UserError } from "../errors";

/** The id Supabase put in a token it signed. Only call this on a token that has just been verified. */
export function sessionIdOf(token: string): string {
  const { session_id } = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()) as { session_id?: string };
  if (!session_id) throw new Error("The session has no id");
  return session_id;
}

/** "Chrome on Mac". Only used to help people recognise their own devices. */
export function deviceName(ua: string) {
  const system = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows"
    : /Mac OS X/.test(ua) ? "Mac" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Linux" : "this device";
  const browser = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox|FxiOS/.test(ua) ? "Firefox"
    : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "";
  return { system, browser, label: [browser, system].filter(Boolean).join(" on ") };
}
export const thisDevice = async () => deviceName((await headers()).get("user-agent") ?? "");

/** Notes a sign-in, which starts its 14-day limit. */
export async function recordSession(token: string, userId: string, method: "passkey" | "email", passkeyId?: string) {
  await maybe(serviceDb().from("sessions").upsert({
    id: sessionIdOf(token), user_id: userId, method, passkey_id: passkeyId ?? null, device: (await thisDevice()).label.slice(0, 80),
  }, { onConflict: "id", ignoreDuplicates: true }));
}

/**
 * Starts a real Supabase session for someone whose passkey has just been
 * checked. The one-time token is made and spent here and never leaves the server.
 */
export async function openSession(userId: string, passkeyId: string): Promise<string> {
  const admin = serviceDb().auth.admin;
  const { data: found, error } = await admin.getUserById(userId);
  if (error || !found.user?.email) throw new Error("No such person");
  const link = await admin.generateLink({ type: "magiclink", email: found.user.email });
  if (link.error) throw link.error;
  const db = await userDb();
  await db.auth.signOut({ scope: "local" }); // never build on whoever was signed in before
  const { data, error: refused } = await db.auth.verifyOtp({ type: "magiclink", token_hash: link.data.properties.hashed_token });
  if (refused || !data.session || data.user?.id !== userId) throw new Error(`Could not start the session: ${refused?.message ?? "wrong person"}`);
  await recordSession(data.session.access_token, userId, "passkey", passkeyId);
  return sessionIdOf(data.session.access_token);
}

/** A client that keeps nothing: for checking a password or code without signing anyone in. */
export function passingClient() {
  const e = supabaseEnv.read();
  return createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function checkPassword(email: string, password: string) {
  const c = passingClient();
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new UserError("That password isn't right.");
  await c.auth.signOut({ scope: "local" });
  return data.user.id;
}

export interface SessionRow { id: string; method: string; device: string; created_at: string; last_seen_at: string }
export async function liveSessions(userId: string): Promise<SessionRow[]> {
  return (await must(serviceDb().from("sessions").select("id,method,device,created_at,last_seen_at").eq("user_id", userId)
    .is("revoked_at", null).gt("expires_at", new Date().toISOString()).gt("last_seen_at", new Date(Date.now() - 3 * 86_400_000).toISOString())
    .order("last_seen_at", { ascending: false }).limit(20))) as SessionRow[];
}
