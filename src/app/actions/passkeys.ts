"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { requireSession, requireUser } from "@/server/auth";
import { maybe, must, serviceDb, userDb } from "@/server/db";
import { UserError, limit } from "@/server/jobs";
import { emailOn, passkeysReady } from "@/server/env";
import { type Ask, begin, confirmEmail, finish } from "@/server/passkeys/approvals";
import { issue, take } from "@/server/passkeys/challenges";
import * as flows from "@/server/passkeys/flows";
import { MAX_PASSKEYS, activeKeys, assertionInput, creationInput, findKey } from "@/server/passkeys/keys";
import { thisDevice } from "@/server/passkeys/sessions";
import { checkCreation, creationOptions } from "@/server/passkeys/webauthn";
import { type ActionState, attempt, clientIp, uuid } from "./shared";

export type Reply<T> = T | { error: string };

/** Like attempt(), for steps that hand something back to the browser. */
async function step<T extends object>(fn: () => Promise<T>): Promise<Reply<T>> {
  try {
    if (!passkeysReady()) throw new UserError("Passkeys aren't available right now. Please try again later.");
    return await fn();
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof UserError) return { error: e.message };
    if (e instanceof z.ZodError) return { error: e.issues[0]?.message ?? "Please check what you entered." };
    console.error("passkey step failed", e);
    return { error: "Something went wrong on our side. Please try again in a moment." };
  }
}

function needEmail() {
  if (!emailOn()) throw new UserError("Recovery by email is turned off.");
}

const name = z.string().trim().min(1, "Enter your name.").max(120);
const email = z.email("Enter a valid email address.").max(200).transform((e) => e.toLowerCase());
const code = z.string().trim().regex(/^\d{6}$/, "Enter the 6 digits from the email.");
const label = z.string().trim().min(1, "Give it a name.").max(60, "Keep the name under 60 characters.");

// Signing up and in --------------------------------------------------------------

export async function startSignUp(who: string) {
  return step(async () => flows.startSignUp(name.parse(who), await clientIp()));
}
export async function startLink(password: string) {
  return step(async () => {
    const { user, sessionId } = await requireSession();
    const p = (await must((await userDb()).from("profiles").select("full_name").eq("id", user.id).single())) as { full_name: string };
    return flows.startLink(user, sessionId, p.full_name, z.string().min(1, "Enter your password.").max(72).parse(password));
  });
}
/** `linking` means a signed-in person is adding their first passkey. The challenge itself knows, and refuses a mismatch. */
export async function created(id: string, response: unknown, linking = false) {
  return step(async () => flows.created(uuid.parse(id), creationInput.parse(response), linking ? (await requireSession()).sessionId : undefined));
}
export async function firstUse(id: string, response: unknown, linking = false) {
  return step(async () => {
    const r = await flows.firstUse(uuid.parse(id), assertionInput.parse(response), linking ? (await requireSession()).sessionId : undefined);
    if (linking) revalidatePath("/app", "layout");
    return r;
  });
}
export async function startSignIn() {
  return step(async () => flows.startSignIn(await clientIp()));
}
export async function signInWithPasskey(id: string, response: unknown) {
  return step(() => flows.signIn(uuid.parse(id), assertionInput.parse(response)));
}

// Losing every passkey --------------------------------------------------------------

export async function startRecovery(address: string) {
  return step(async () => {
    needEmail();
    const { id, send } = await flows.startRecovery(email.parse(address), await clientIp());
    after(() => send().catch((e) => console.error("recovery email failed", e)));
    return { id };
  });
}
export async function recoverWithCode(id: string, digits: string) {
  return step(async () => {
    needEmail();
    return flows.recoverWithCode(uuid.parse(id), code.parse(digits));
  });
}

// Approving one action ----------------------------------------------------------------

const words = z.string().trim().min(10, "Add a little more detail.").max(3000, "Keep this under 3,000 characters.");
const ask = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("pay"), job: uuid }), z.object({ kind: z.literal("accept"), job: uuid }),
  z.object({ kind: z.literal("report"), job: uuid, reason: words }),
  z.object({ kind: z.literal("move") }), z.object({ kind: z.literal("password_off") }), z.object({ kind: z.literal("stop_recovery") }),
  z.object({ kind: z.literal("add_passkey"), passkey: uuid }), z.object({ kind: z.literal("remove_passkey"), passkey: uuid }),
  z.object({ kind: z.literal("recovery_email"), email }), z.object({ kind: z.literal("staff_refund"), job: uuid }),
  z.object({ kind: z.literal("staff_payout"), job: uuid, refund: z.string().trim().min(1, "Enter an amount.").max(20), note: z.string().trim().min(10, "Explain the decision. The customer will read this.").max(2000) }),
]);
const proof = z.union([z.object({ passkey: assertionInput }), z.object({ password: z.string().min(1, "Enter your password.").max(72) })]);

export async function beginApproval(what: Ask) {
  // Paying with a password doesn't need passkeys to be set up, so this isn't behind step()'s check.
  return plain(async () => {
    const a = ask.parse(what);
    if (a.kind === "recovery_email" || a.kind === "password_off") needEmail();
    return begin(a);
  });
}
export async function finishApproval(id: string, answer: unknown) {
  return plain(async () => {
    const r = await finish(uuid.parse(id), proof.parse(answer));
    revalidatePath("/app", "layout");
    revalidatePath("/admin", "layout");
    return r;
  });
}
async function plain<T extends object>(fn: () => Promise<T>): Promise<Reply<T>> {
  let out: T | undefined;
  const r = await attempt(async () => { out = await fn(); });
  return out ?? { error: r.fields ? Object.values(r.fields)[0]! : r.error ?? "Please try again." };
}

// Looking after passkeys --------------------------------------------------------------

/** Another passkey, made on whichever device they pick. It does nothing until an existing one approves it. */
export async function startAnother() {
  return step(async () => {
    const { user, sessionId } = await requireSession();
    await limit(`add-passkey:${user.id}`, 10, 3600);
    const keys = await activeKeys(user.id);
    if (!keys.length) throw new UserError("Set up a passkey first.");
    if (keys.length >= MAX_PASSKEYS) throw new UserError(`You can have up to ${MAX_PASSKEYS} passkeys. Remove one you don't use first.`);
    const p = (await must((await userDb()).from("profiles").select("full_name").eq("id", user.id).single())) as { full_name: string };
    const { id, bytes } = await issue("another", { userId: user.id, sessionId });
    return { id, options: await creationOptions({ challenge: bytes, userId: user.id, name: p.full_name, exclude: keys }) };
  });
}
export async function anotherCreated(id: string, response: unknown) {
  return step(async () => {
    const { user, sessionId } = await requireSession();
    const c = await take(uuid.parse(id), "another", sessionId);
    const input = creationInput.parse(response);
    const key = await checkCreation(input, c.challenge);
    if (!key || (await findKey(key.credential_id))) throw new UserError("We couldn't add that passkey. Please try again.");
    const here = (await thisDevice()).label;
    const row = (await must(serviceDb().from("passkeys").insert({
      ...key, user_id: user.id, name: input.authenticatorAttachment === "cross-platform" ? "Another device" : here,
    }).select("id").single())) as { id: string };
    return { passkey: row.id };
  });
}
export async function renamePasskey(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const user = await requireUser();
    const v = z.object({ name: label }).parse({ name: f.get("name") });
    await must(serviceDb().from("passkeys").update(v).eq("id", uuid.parse(f.get("passkey"))).eq("user_id", user.id).eq("status", "active").select("id").single());
    revalidatePath("/app/settings");
    return { ok: true, message: "Renamed." };
  });
}
export async function confirmRecoveryEmail(id: string, digits: string) {
  return plain(async () => {
    needEmail();
    const r = await confirmEmail(uuid.parse(id), code.parse(digits));
    revalidatePath("/app", "layout");
    return r;
  });
}
export async function signOutOthers(): Promise<ActionState> {
  return attempt(async () => {
    const { user, sessionId } = await requireSession();
    await maybe(serviceDb().rpc("revoke_sessions", { p_user: user.id, p_except: sessionId }));
    revalidatePath("/app/settings");
    return { ok: true, message: "Every other device is signed out." };
  });
}
