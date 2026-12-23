import "server-only";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { z } from "zod";
import type { Passkey, Recovery } from "@/lib/types";
import { maybe, must, serviceDb } from "../db";
import { checkAssertion } from "./webauthn";

export const MAX_PASSKEYS = 10;

export async function activeKeys(userId: string): Promise<Passkey[]> {
  return (await must(serviceDb().from("passkeys").select("*").eq("user_id", userId).eq("status", "active").order("created_at"))) as Passkey[];
}
export async function findKey(credentialId: string): Promise<Passkey | null> {
  return (await maybe(serviceDb().from("passkeys").select("*").eq("credential_id", credentialId).maybeSingle())) as Passkey | null;
}
export async function pendingRecovery(userId: string): Promise<Recovery | null> {
  return (await maybe(serviceDb().from("recoveries").select("*").eq("user_id", userId).eq("status", "waiting").maybeSingle())) as Recovery | null;
}

/** Checks a signature from a stored passkey, and remembers its use count so a copied one stands out. */
export async function checkKey(key: Passkey, response: AuthenticationResponseJSON, challenge: string): Promise<boolean> {
  const counter = await checkAssertion(response, challenge, key);
  if (counter === null) return false;
  const handle = response.response.userHandle;
  if (handle && Buffer.from(handle, "base64url").toString("hex") !== key.user_id.replaceAll("-", "")) return false;
  const saved = (await must(serviceDb().from("passkeys").update({ counter, last_used_at: new Date().toISOString() })
    .eq("id", key.id).eq("counter", key.counter).select("id"))) as unknown[];
  return saved.length === 1 || counter === 0;
}

// What a browser may send us. The values are only trusted after the signature checks.
const b64 = z.string().max(6000).regex(/^[A-Za-z0-9_-]*$/);
const shared = { id: b64.min(16), rawId: b64, type: z.literal("public-key"), authenticatorAttachment: z.enum(["platform", "cross-platform"]).optional().catch(undefined) };
export const creationInput = z.object({
  ...shared, clientExtensionResults: z.object({}).default({}),
  response: z.object({ clientDataJSON: b64, attestationObject: b64, transports: z.array(z.enum(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"]).catch("internal")).max(8).optional() }),
});
export const assertionInput = z.object({
  ...shared, clientExtensionResults: z.object({}).default({}),
  response: z.object({ clientDataJSON: b64, authenticatorData: b64, signature: b64, userHandle: b64.optional() }),
});
