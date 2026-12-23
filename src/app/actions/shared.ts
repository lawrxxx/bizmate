import "server-only";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { UserError } from "@/server/jobs";

export interface ActionState { ok?: boolean; error?: string; message?: string; fields?: Record<string, string> }

/** Turns thrown errors into something kind to show. Details go to the server log only. */
export async function attempt(fn: () => Promise<ActionState | void>): Promise<ActionState> {
  try {
    return (await fn()) ?? { ok: true };
  } catch (e) {
    unstable_rethrow(e); // redirects are not errors
    if (e instanceof UserError) return { error: e.message };
    if (e instanceof z.ZodError) {
      const fields: Record<string, string> = {};
      for (const i of e.issues) fields[String(i.path[0] ?? "form")] ??= i.message;
      return { error: "Please check the highlighted fields.", fields };
    }
    console.error("action failed", e);
    return { error: "Something went wrong on our side. Please try again in a moment." };
  }
}
export const uuid = z.uuid("Please refresh the page and try again.");
export const clientIp = async () => (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
