"use client";
import { useSyncExternalStore } from "react";
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { created, firstUse } from "@/app/actions/passkeys";
import type { Step } from "@/server/passkeys/flows";

export type Support = "checking" | "yes" | "no" | "in-app" | "wrong-address";

function look(origin: string): Support {
  if (/FBAN|FBAV|Instagram|Line\/|TikTok|musical_ly|Snapchat|; wv\)/i.test(navigator.userAgent)) return "in-app";
  if (!browserSupportsWebAuthn()) return "no";
  return location.origin === origin ? "yes" : "wrong-address";
}
const never = () => () => {};
/** Can this browser use a passkey here? Unknown until the page is running. */
export const useSupport = (origin: string): Support => useSyncExternalStore(never, () => look(origin), () => "checking");

/** What went wrong, in words that say what to do. */
export function explain(e: unknown): string {
  const name = e instanceof Error ? e.name : "";
  if (name === "NotAllowedError" || name === "AbortError") return "That was cancelled or took too long. Nothing has changed, so you can try again.";
  if (name === "InvalidStateError") return "This device already has a passkey for your account.";
  if (name === "NotSupportedError" || name === "ConstraintError") return "This device can't make the kind of passkey we need. Set up a screen lock, or use your phone instead.";
  if (name === "SecurityError") return "Passkeys only work on our own web address. Check the address bar and try again.";
  return "Your device couldn't do that. Please try again.";
}

type Creation = Extract<Step, { step: "create" }>;
type Check = Extract<Step, { step: "check" }>;
export type Done = Extract<Step, { step: "done" }>;
export type Outcome = { done: Done } | { again: Check } | { error: string };

/** Makes a passkey, then has it sign once. Some browsers want another tap in between; then we hand the second half back. */
export async function make(c: Creation, linking = false): Promise<Outcome> {
  let next;
  try {
    next = await created(c.id, await startRegistration({ optionsJSON: c.options }), linking);
  } catch (e) { return { error: explain(e) }; }
  if ("error" in next) return next;
  return next.step === "check" ? check(next, linking, true) : { error: "Please try again." };
}
export async function check(c: Check, linking = false, automatic = false): Promise<Outcome> {
  try {
    const r = await firstUse(c.id, await startAuthentication({ optionsJSON: c.options }), linking);
    return "error" in r ? r : r.step === "done" ? { done: r } : { error: "Please try again." };
  } catch (e) {
    return automatic ? { again: c } : { error: explain(e) };
  }
}
export const assert = (options: Check["options"]) => startAuthentication({ optionsJSON: options });
export { startRegistration };
