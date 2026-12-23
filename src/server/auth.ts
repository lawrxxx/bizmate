import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import type { Business, StaffRole } from "@/lib/types";
import { maybe, serviceDb, userDb } from "./db";

export const getUser = cache(async () => {
  const db = await userDb();
  const { data } = await db.auth.getUser();
  return data.user;
});

export async function requireUser() {
  return (await getUser()) ?? redirect("/login");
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
