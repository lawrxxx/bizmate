import "server-only";
import { createHash, randomInt, randomUUID } from "node:crypto";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { formatTime } from "@/lib/utils";
import { audit, must, serviceDb, userDb } from "../db";
import { UserError, limit } from "../jobs";
import { guardian, sponsor } from "../stellar/config";
import { queueTx, requeueFailed, getTxByKey, settle } from "../stellar/driver";
import { accountAddress, recoverySeconds } from "../stellar/smart-account";
import { wakeWorker } from "../worker";
import { issue, peek, take } from "./challenges";
import { activeKeys, findKey, pendingRecovery, checkKey } from "./keys";
import { checkPassword, openSession, passingClient, recordSession, thisDevice } from "./sessions";
import { type NewKey, checkAssertion, checkCreation, creationOptions, requestOptions } from "./webauthn";

/** What the browser should do next. */
export type Step =
  | { step: "create"; id: string; options: Awaited<ReturnType<typeof creationOptions>> }
  | { step: "check"; id: string; options: Awaited<ReturnType<typeof requestOptions>> }
  | { step: "done"; next?: string; message?: string; readyAt?: string };

/**
 * Who a new passkey is for. "link" is someone already signed in by email;
 * "recover" is someone who has shown they own the recovery email.
 */
interface Purpose { mode: "signup" | "link" | "recover"; userId: string; name: string; label: string }

const REFUSED = "We couldn't confirm that passkey. Please try again.";
const short = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);
export const internalEmail = (userId: string) => `u-${userId}@passkey.bizmate.invalid`;
export const isInternalEmail = (email?: string) => !!email?.endsWith("@passkey.bizmate.invalid");

async function askToCreate(p: Purpose, sessionId?: string): Promise<Step> {
  const { id, bytes } = await issue("create", { data: p, sessionId, ...(p.mode !== "signup" ? { userId: p.userId } : {}) });
  const exclude = p.mode === "signup" ? [] : await activeKeys(p.userId);
  return { step: "create", id, options: await creationOptions({ challenge: bytes, userId: p.userId, name: p.name, exclude }) };
}

export async function startSignUp(name: string, ip: string): Promise<Step> {
  await limit(`passkey-signup:${ip}`, 10, 3600);
  await limit("passkey-signup:all", 500, 86_400); // each one costs us a little to open
  return askToCreate({ mode: "signup", userId: randomUUID(), name, label: (await thisDevice()).label });
}

/** Being signed in isn't enough to add the first passkey: a session left open must not become someone else's key. */
export async function startLink(user: { id: string; email?: string }, sessionId: string, name: string, password: string): Promise<Step> {
  await limit(`password:${user.id}`, 10, 900);
  if ((await activeKeys(user.id)).length) throw new UserError("You already have a passkey. Add another one from the list.");
  if (!user.email || (await checkPassword(user.email, password)) !== user.id) throw new UserError("That password isn't right.");
  return askToCreate({ mode: "link", userId: user.id, name: name || user.email, label: (await thisDevice()).label }, sessionId);
}

/** The passkey exists. Before we rely on it, have it sign something. */
export async function created(id: string, response: RegistrationResponseJSON, sessionId?: string): Promise<Step> {
  const c = await take<Purpose>(id, "create", sessionId);
  const key = await checkCreation(response, c.challenge);
  if (!key) throw new UserError(REFUSED);
  if (await findKey(key.credential_id)) throw new UserError("That passkey is already in use.");
  const next = await issue("first-use", { data: { ...c.data, key }, sessionId, ...(c.user_id ? { userId: c.user_id } : {}) });
  return { step: "check", id: next.id, options: await requestOptions({ challenge: next.bytes, allow: [key] }) };
}

export async function firstUse(id: string, response: AuthenticationResponseJSON, sessionId?: string): Promise<Step> {
  const c = await take<Purpose & { key: NewKey }>(id, "first-use", sessionId);
  const { key, mode, userId, name, label } = c.data;
  const counter = await checkAssertion(response, c.challenge, key);
  if (counter === null) throw new UserError(REFUSED);
  const stored = { ...key, counter, name: label };
  if (mode === "signup") {
    const admin = serviceDb().auth.admin;
    // The address is a placeholder Supabase needs. It can't receive mail or be used to sign in.
    const { error } = await admin.createUser({
      id: userId, email: internalEmail(userId), email_confirm: true, user_metadata: { full_name: name }, app_metadata: { purpose: "passkey" },
    });
    if (error) throw error;
    let keyId: string;
    try {
      keyId = await link(userId, stored);
    } catch (e) {
      await admin.deleteUser(userId); // nothing half-made is left behind
      throw e;
    }
    await openSession(userId, keyId);
    wakeWorker();
    return { step: "done", next: "/onboarding" };
  }
  if (mode === "link") {
    const keyId = await link(userId, stored);
    const { data } = await (await userDb()).auth.getSession();
    // This sign-in continues. Any other one that came in by email ends here.
    await recordSession(data.session!.access_token, userId, "email", keyId);
    await must(serviceDb().rpc("revoke_sessions", { p_user: userId, p_except: sessionId }));
    wakeWorker();
    return { step: "done", message: "Your passkey is ready. Use it next time you sign in." };
  }
  // The network starts counting when it hears about this, a few seconds from now.
  const wait = await recoverySeconds(), readyAt = new Date(Date.now() + (wait + Math.min(60, wait)) * 1000);
  const started = await must(serviceDb().rpc("start_recovery", {
    p_user: userId, p: stored, p_ready: readyAt.toISOString(), p_source: guardian().publicKey(),
  }));
  if (!started) throw new UserError("A recovery is already under way for this account.");
  wakeWorker();
  return { step: "done", readyAt: readyAt.toISOString() };
}

const link = async (userId: string, key: NewKey & { name: string }) => (await must(serviceDb().rpc("link_first_passkey", {
  p_user: userId, p: key, p_address: accountAddress(key.credential_id), p_source: sponsor().publicKey(),
}))) as string;

// Signing in ---------------------------------------------------------------------

export async function startSignIn(ip: string): Promise<Step> {
  await limit(`passkey-signin:${ip}`, 60, 900);
  const { id, bytes } = await issue("sign-in", {});
  return { step: "check", id, options: await requestOptions({ challenge: bytes }) };
}

export async function signIn(id: string, response: AuthenticationResponseJSON): Promise<Step> {
  const c = await take(id, "sign-in");
  const key = await findKey(response.id);
  if (!key || key.status === "removed") throw new UserError("That passkey isn't linked to a BizMate account any more. Try another one, or create an account.");
  if (!(await checkKey(key, response, c.challenge))) throw new UserError(REFUSED);
  if (key.status === "pending") throw new UserError("That passkey was never finished. Sign in with your other one, then add it again.");
  if (key.status === "waiting") await finishRecovery(key.user_id, key.id);
  // Someone who can still sign in doesn't need recovering, so this stops any attempt by someone else.
  else await stopRecovery(key.user_id, "signed in with a passkey");
  await openSession(key.user_id, key.id);
  return { step: "done", next: "/app" };
}

// Recovery -----------------------------------------------------------------------

interface Asked { email: string }

/** Emails a 6-digit code to an address, through Supabase. Only ever proves who owns the inbox. */
export async function sendCode(email: string) {
  const db = serviceDb();
  const known = (await must(db.rpc("find_account_by_email", { p_email: email }))) as { user_id: string; has_login: boolean }[];
  if (!known.some((k) => k.has_login)) {
    const { error } = await db.auth.admin.createUser({ email, email_confirm: true, app_metadata: { purpose: "email_check" } });
    if (error) throw error;
  }
  const { error } = await passingClient().auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  if (error) throw error;
}

/** Signs nobody in: the session Supabase hands back is thrown away unused. */
export async function checkCode(email: string, code: string): Promise<boolean> {
  const c = passingClient();
  const { data, error } = await c.auth.verifyOtp({ email, token: code, type: "email" });
  if (error || !data.user) return false;
  await c.auth.signOut({ scope: "local" });
  if (data.user.app_metadata.purpose === "email_check") await serviceDb().auth.admin.deleteUser(data.user.id);
  return true;
}

/** Same answer whether or not we know the address. The email goes out afterwards, so timing says nothing either. */
export async function startRecovery(email: string, ip: string): Promise<{ id: string; send: () => Promise<void> }> {
  await limit(`recover-ip:${ip}`, 10, 3600);
  await limit(`recover-mail:${short(email)}`, 5, 3600);
  const { id } = await issue("recover-code", { minutes: 15, data: { email } satisfies Asked });
  return {
    id,
    send: async () => {
      const known = (await must(serviceDb().rpc("find_account_by_email", { p_email: email }))) as { checking: boolean }[];
      if (known.some((k) => !k.checking)) await sendCode(email);
      else await new Promise((r) => setTimeout(r, randomInt(50, 200)));
    },
  };
}

export async function recoverWithCode(id: string, code: string): Promise<Step | { step: "password" } | { step: "waiting"; readyAt: string }> {
  const c = await peek<Asked>(id, "recover-code");
  await limit(`recover-code:${id}`, 5, 1800);
  await limit(`recover-code:${short(c.data.email)}`, 10, 3600);
  const known = (await must(serviceDb().rpc("find_account_by_email", { p_email: c.data.email }))) as { user_id: string; checking: boolean }[];
  const account = known.find((k) => !k.checking);
  if (!(await checkCode(c.data.email, code)) || !account) throw new UserError("That code isn't right, or it has expired.");
  await take(id, "recover-code");
  const userId = account.user_id;
  if (!(await activeKeys(userId)).length) return { step: "password" };
  const already = await pendingRecovery(userId);
  if (already) return { step: "waiting", readyAt: already.ready_at };
  await limit(`recover:${userId}`, 3, 86_400);
  await audit(userId, "recovery.email_confirmed", null, null, {});
  const profile = (await must(serviceDb().from("profiles").select("full_name").eq("id", userId).single())) as { full_name: string };
  return askToCreate({ mode: "recover", userId, name: profile.full_name || "BizMate", label: (await thisDevice()).label });
}

/** The wait is over: the network itself checks that before letting the new passkey in. */
async function finishRecovery(userId: string, passkeyId: string) {
  const r = await pendingRecovery(userId);
  if (!r || r.passkey_id !== passkeyId) throw new UserError("That recovery was stopped. If it wasn't you, sign in with your usual passkey.");
  if (Date.parse(r.ready_at) > Date.now()) {
    throw new UserError(`You'll be able to sign in with this passkey from ${formatTime(r.ready_at)}. The wait gives the account's owner time to stop someone else.`);
  }
  const key = `recovery:${r.id}:finish`;
  const before = await getTxByKey(key);
  if (before?.status === "failed") await requeueFailed(before.id, userId);
  const announce = await getTxByKey(`recovery:${r.id}:announce`);
  await queueTx({ key, kind: "finish_recovery", source: sponsor().publicKey(), userId, params: { passkey: passkeyId, recovery: r.id }, dependsOn: announce?.id });
  if ((await settle(key, randomUUID(), 45_000)).status !== "confirmed") throw new UserError("We're still opening your account. Please try again in a minute.");
}

export async function stopRecovery(userId: string, why: string): Promise<boolean> {
  if (!(await pendingRecovery(userId))) return false;
  const stopped = (await must(serviceDb().rpc("cancel_recovery", { p_user: userId, p_source: guardian().publicKey(), p_why: why }))) as boolean;
  if (stopped) wakeWorker();
  return stopped;
}
