import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import type { Business, StaffRole } from "@/lib/types";
import { maybe, must, serviceDb, userDb } from "./db";
import { sessionIdOf } from "./passkeys/sessions";

export const getUser = cache(async () => {
  const db = await userDb();
  const { data } = await db.auth.getUser();
  // Our own limits too: expired after 14 days or 3 idle ones, or signed out from elsewhere.
  return data.user && (await must(db.rpc("check_session"))) ? data.user : null;
});

/** For anything sensitive: the person, and exactly which sign-in is asking. */
export async function requireSession() {
  const user = await requireUser();
  const { data } = await (await userDb()).auth.getSession(); // the same token getUser has just verified
  return { user, sessionId: sessionIdOf(data.session!.access_token) };
}

export async function requireUser() {
  // People with no session at all are stopped earlier, in the proxy.
  return (await getUser()) ?? redirect("/login?problem=expired");
}

export const getBusiness = cache(async (): Promise<Business | null> => {
  const db = await userDb();
  // Row-level security limits this to businesses the person belongs to.
  return maybe(db.from("businesses").select("*").limit(1).maybeSingle());
});

export async function requireBusiness() {
  const user = await requireUser();
  const business = (await getBusiness()) ?? redirect("/onboarding");
  return { user, business };
}

export const getStaffRole = cache(async (): Promise<StaffRole | null> => {
  const user = await getUser();
  if (!user) return null;
  const row = await maybe(serviceDb().from("staff").select("role").eq("user_id", user.id).maybeSingle());
  return (row as { role: StaffRole } | null)?.role ?? null;
});

/** Finance and admin may move money. Support can look and retry work. */
export async function requireStaff(...roles: StaffRole[]) {
  const user = await requireUser();
  const role = await getStaffRole();
  if (!role || (roles.length > 0 && !roles.includes(role))) redirect("/app");
  return { user, role };
}
