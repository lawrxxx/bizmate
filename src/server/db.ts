import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseEnv } from "./env";
import { SESSION_COOKIE } from "./session-cookie";

let service: SupabaseClient | undefined;

/**
 * Bypasses row-level security. Only for backend work, after the caller's
 * rights have been checked.
 */
export function serviceDb(): SupabaseClient {
  if (!service) {
    const e = supabaseEnv.read();
    service = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return service;
}

/** Acts as the signed-in person, so row-level security applies. */
export async function userDb(): Promise<SupabaseClient> {
  // Cookies first: this marks the page as per-request, so a build never runs it.
  const store = await cookies();
  const e = supabaseEnv.read();
  return createServerClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookieOptions: SESSION_COOKIE,
    cookies: {
      getAll: () => store.getAll(),
      setAll: (all) => {
        try {
          for (const { name, value, options } of all) store.set(name, value, options);
        } catch {
          // Pages cannot set cookies. proxy.ts refreshes the session instead.
        }
      },
    },
  });
}

/** Unwraps a Supabase result, turning an error into an exception. */
export async function must<T>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data as NonNullable<T>;
}
export async function maybe<T>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data;
}

export async function audit(
  actor: string, action: string, jobId: string | null, businessId: string | null, detail: Record<string, unknown> = {},
) {
  await maybe(serviceDb().rpc("audit", {
    p_actor: actor, p_action: action, p_job: jobId, p_business: businessId, p_detail: detail,
  }));
}
export async function note(jobId: string, agent: string | null, message: string) {
  await maybe(serviceDb().rpc("note", { p_job: jobId, p_agent: agent, p_message: message }));
}
