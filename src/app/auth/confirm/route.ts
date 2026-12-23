import type { EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { userDb } from "@/server/db";

/** Where links in sign-up and password emails land. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const next = q.get("next") === "/reset" ? "/reset" : "/app";
  const db = await userDb();
  const code = q.get("code"), token_hash = q.get("token_hash");
  const { error } = code ? await db.auth.exchangeCodeForSession(code)
    : token_hash ? await db.auth.verifyOtp({ token_hash, type: (q.get("type") ?? "email") as EmailOtpType })
    : { error: new Error("missing") };
  redirect(error ? "/login?problem=link" : next);
}
