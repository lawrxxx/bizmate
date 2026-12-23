"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireBusiness, requireUser } from "@/server/auth";
import { must, serviceDb, userDb } from "@/server/db";
import { appEnv } from "@/server/env";
import { UserError, limit } from "@/server/jobs";
import { type ActionState, attempt } from "./shared";

const email = z.email("Enter a valid email address.").max(200);
const password = z.string().min(10, "Use at least 10 characters.").max(72, "Use 72 characters or fewer.");
const name = z.string().trim().min(1, "Enter your name.").max(120);
const ip = async () => (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
const form = (f: FormData) => Object.fromEntries(f) as Record<string, string>;

export async function signUp(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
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
    if (!data.session) return { ok: true, message: `We've sent a link to ${v.email}. Open it to finish signing up.` };
    redirect("/onboarding");
  });
}

export async function signIn(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const v = z.object({ email, password: z.string().min(1, "Enter your password.") }).parse(form(f));
    await limit(`signin:${await ip()}`, 30, 900);
    const { error } = await (await userDb()).auth.signInWithPassword(v);
    if (error) throw new UserError(error.code === "email_not_confirmed" ? "Open the link in the email we sent you first." : "That email and password don't match.");
    redirect("/app");
  });
}

export async function signOut() {
  await (await userDb()).auth.signOut();
  redirect("/");
}

export async function sendReset(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    const v = z.object({ email }).parse(form(f));
    await limit(`reset:${await ip()}`, 5, 3600);
    await (await userDb()).auth.resetPasswordForEmail(v.email, { redirectTo: `${appEnv.read().APP_URL}/auth/confirm?next=/reset` });
    // Same answer either way, so this can't be used to find out who has an account.
    return { ok: true, message: "If there's an account with that email, a link is on its way." };
  });
}

export async function setPassword(_: ActionState, f: FormData): Promise<ActionState> {
  return attempt(async () => {
    await requireUser();
    const v = z.object({ password }).parse(form(f));
    const { error } = await (await userDb()).auth.updateUser({ password: v.password });
    if (error) throw new UserError(error.code === "same_password" ? "That's already your password." : "We couldn't change your password. Sign in again and retry.");
    return { ok: true, message: "Your password is changed." };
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
    const v = business.parse(form(f));
    await must(serviceDb().rpc("create_business", { p_user: user.id, p: v }));
    const draft = form(f).draft;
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
