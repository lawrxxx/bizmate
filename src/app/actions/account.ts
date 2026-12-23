"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireBusiness, requireSession, requireUser } from "@/server/auth";
import { SAMPLE_BUSINESS, SAMPLE_REQUEST } from "@/lib/sample";
import { maybe, must, serviceDb, userDb } from "@/server/db";
import { appEnv, emailOn } from "@/server/env";
import { UserError, limit } from "@/server/jobs";
import { take } from "@/server/passkeys/challenges";
import { checkPassword, recordSession } from "@/server/passkeys/sessions";
import { type ActionState, attempt, clientIp as ip, uuid } from "./shared";

const email = z.email("Enter a valid email address.").max(200);
const password = z.string().min(10, "Use at least 10 characters.").max(72, "Use 72 characters or fewer.");
const name = z.string().trim().min(1, "Enter your name.").max(120);
const form = (f: FormData) => Object.fromEntries(f) as Record<string, string>;

/** The forms are hidden when email is off. This is what actually stops it. */
function needEmail() {
  if (!emailOn()) throw new UserError("Email sign-in is turned off. Use your passkey.");
}

export async function signUp(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    needEmail();
    const v = z.object({ full_name: name, email, password }).parse(form(f));
    await limit(`signup:${await ip()}`, 10, 3600);
    const db = await userDb();
    const { data, error } = await db.auth.signUp({
      email: v.email, password: v.password,
      options: { data: { full_name: v.full_name }, emailRedirectTo: `${appEnv.read().APP_URL}/auth/confirm` },
    });
    if (error) {
      if (error.code === "user_already_exists") throw new UserError("There's already an account with this email. Sign in instead.");
      throw new UserError(error.code === "weak_password" ? "Choose a stronger password." : "We couldn't create your account. Please try again.");
    }
    if (data.session) await recordSession(data.session.access_token, data.session.user.id, "email");
    else return { ok: true, message: `We've sent a link to ${v.email}. Open it to finish signing up.` };
    redirect("/onboarding");
  });
}

export async function signIn(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    needEmail();
    const v = z.object({ email, password: z.string().min(1, "Enter your password.") }).parse(form(f));
    await limit(`signin:${await ip()}`, 30, 900);
    const { data, error } = await (await userDb()).auth.signInWithPassword(v);
    if (error) throw new UserError(error.code === "email_not_confirmed" ? "Open the link in the email we sent you first." : "That email and password don't match.");
    await recordSession(data.session.access_token, data.user.id, "email");
    redirect("/app");
  });
}

export async function signOut() {
  const { user, sessionId } = await requireSession();
  await maybe(serviceDb().from("sessions").update({ revoked_at: new Date().toISOString() }).eq("id", sessionId).eq("user_id", user.id));
  await (await userDb()).auth.signOut({ scope: "local" });
  redirect("/");
}

export async function sendReset(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    needEmail();
    const v = z.object({ email }).parse(form(f));
    await limit(`reset:${await ip()}`, 5, 3600);
    await (await userDb()).auth.resetPasswordForEmail(v.email, { redirectTo: `${appEnv.read().APP_URL}/auth/confirm?next=/reset` });
    // Same answer either way, so this can't be used to find out who has an account.
    return { ok: true, message: "If there's an account with that email, a link is on its way." };
  });
}

async function storePassword(password: string) {
  const { error } = await (await userDb()).auth.updateUser({ password });
  if (error) throw new UserError(error.code === "same_password" ? "That's already your password." : "We couldn't change your password. Sign in again and retry.");
}

/** After a reset link. The ticket shows this browser really came through one. */
export async function resetPassword(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    needEmail();
    const { sessionId } = await requireSession();
    const v = z.object({ password, ticket: uuid }).parse(form(f));
    await take(v.ticket, "reset", sessionId);
    await storePassword(v.password);
    redirect("/app");
  });
}

export async function changePassword(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    needEmail();
    const { user, sessionId } = await requireSession();
    const v = z.object({ current: z.string().min(1, "Enter your current password.").max(72), password }).parse(form(f));
    await limit(`password:${user.id}`, 10, 900);
    if ((await checkPassword(user.email!, v.current)) !== user.id) throw new UserError("That password isn't right.");
    await storePassword(v.password);
    await must(serviceDb().rpc("revoke_sessions", { p_user: user.id, p_except: sessionId }));
    return { ok: true, message: "Your password is changed, and other devices are signed out." };
  });
}

const text = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters.`).default("");
const business = z.object({
  name: z.string().trim().min(1, "Enter your business name.").max(120),
  industry: z.string().trim().min(2, "Tell us what kind of business it is.").max(120),
  description: z.string().trim().min(10, "A sentence or two helps us do better work.").max(2000),
  location: text(160), customers: text(600), contact_phone: text(60),
  website: text(300).refine((s) => !s || z.url().safeParse(/^https?:\/\//.test(s) ? s : `https://${s}`).success, "That doesn't look like a web address."),
  contact_email: z.union([z.literal(""), email]).default(""),
});

export async function createBusiness(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const user = await requireUser();
    const sample = f.get("sample") === "yes";
    const v = business.parse(sample ? SAMPLE_BUSINESS : form(f));
    await must(serviceDb().rpc("create_business", { p_user: user.id, p: v }));
    const draft = form(f).draft || (sample ? SAMPLE_REQUEST : "");
    redirect(draft ? `/app/new?request=${encodeURIComponent(draft.slice(0, 1500))}` : "/app");
  });
}

export async function updateBusiness(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { business: b } = await requireBusiness();
    await must((await userDb()).from("businesses").update(business.parse(form(f))).eq("id", b.id).select("id").single());
    revalidatePath("/app", "layout");
    return { ok: true, message: "Business details saved." };
  });
}

export async function updateProfile(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const user = await requireUser();
    const v = z.object({ full_name: name }).parse(form(f));
    await must((await userDb()).from("profiles").update(v).eq("id", user.id).select("id").single());
    revalidatePath("/app", "layout");
    return { ok: true, message: "Name saved." };
  });
}
