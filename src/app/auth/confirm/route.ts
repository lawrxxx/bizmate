import type { EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { userDb } from "@/server/db";
import { emailOn } from "@/server/env";
import { issue } from "@/server/passkeys/challenges";
import { activeKeys } from "@/server/passkeys/keys";
import { recordSession, sessionIdOf } from "@/server/passkeys/sessions";

/** Where links in sign-up and password emails land. */
export async function GET(req: Request) {
  if (!emailOn()) redirect("/login");
  const q = new URL(req.url).searchParams;
  const reset = q.get("next") === "/reset";
  const db = await userDb();
  const code = q.get("code"), token_hash = q.get("token_hash");
  const { data, error } = code ? await db.auth.exchangeCodeForSession(code)
    : token_hash ? await db.auth.verifyOtp({ token_hash, type: (q.get("type") ?? "email") as EmailOtpType })
    : { data: null, error: new Error("missing") };
  const session = data?.session, user = data?.user;
  if (error || !session || !user) redirect("/login?problem=link");
  // With a passkey on the account, reaching the inbox is not enough to get in.
  if ((await activeKeys(user.id)).length) {
    await db.auth.signOut({ scope: "local" });
    redirect("/login?problem=passkey");
  }
  await recordSession(session.access_token, user.id, "email");
  if (!reset) redirect("/app");
  const ticket = await issue("reset", { userId: user.id, sessionId: sessionIdOf(session.access_token), minutes: 30 });
  redirect(`/reset?ticket=${ticket.id}`);
}
