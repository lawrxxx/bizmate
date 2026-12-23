import "server-only";
import {
  type AuthenticationResponseJSON, type AuthenticatorTransportFuture, type RegistrationResponseJSON,
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { convertCOSEtoPKCS } from "@simplewebauthn/server/helpers";
import type { Passkey } from "@/lib/types";
import { appEnv } from "../env";

const ES256 = -7; // The one curve Stellar's passkey checker supports.

/** Passkeys belong to one web address. Both values come from our own settings, never from the request. */
export function site() {
  const url = new URL(appEnv.read().APP_URL);
  if (url.protocol !== "https:" && url.hostname !== "localhost") throw new Error("Passkeys need APP_URL to start with https://");
  return { origin: url.origin, rpId: url.hostname };
}

export interface NewKey { credential_id: string; public_key: string; counter: number; transports: string[]; synced: boolean }

const uuidBytes = (id: string) => new Uint8Array(Buffer.from(id.replaceAll("-", ""), "hex"));
export const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64url");
export const fromB64 = (s: string) => new Uint8Array(Buffer.from(s, "base64url"));

export function creationOptions(o: { challenge: Uint8Array; userId: string; name: string; exclude?: Pick<Passkey, "credential_id" | "transports">[] }) {
  return generateRegistrationOptions({
    rpID: site().rpId, rpName: "BizMate", challenge: new Uint8Array(o.challenge), userID: uuidBytes(o.userId), userName: o.name, userDisplayName: o.name,
    attestationType: "none", supportedAlgorithmIDs: [ES256],
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    excludeCredentials: (o.exclude ?? []).map((k) => ({ id: k.credential_id, transports: k.transports as AuthenticatorTransportFuture[] })),
  });
}

export function requestOptions(o: { challenge: Uint8Array; allow?: Pick<Passkey, "credential_id" | "transports">[] }) {
  return generateAuthenticationOptions({
    rpID: site().rpId, challenge: new Uint8Array(o.challenge), userVerification: "required",
    allowCredentials: (o.allow ?? []).map((k) => ({ id: k.credential_id, transports: k.transports as AuthenticatorTransportFuture[] })),
  });
}

/** Being framed by another site is never legitimate here. */
function embedded(clientDataJSON: string) {
  const c = JSON.parse(Buffer.from(clientDataJSON, "base64url").toString()) as { crossOrigin?: boolean; topOrigin?: string };
  return c.crossOrigin === true || c.topOrigin !== undefined;
}

/** Null for anything that doesn't check out. */
export async function checkCreation(response: RegistrationResponseJSON, challenge: string): Promise<NewKey | null> {
  try {
    const { origin, rpId } = site();
    if (embedded(response.response.clientDataJSON)) return null;
    const r = await verifyRegistrationResponse({
      response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpId, requireUserVerification: true, supportedAlgorithmIDs: [ES256],
    });
    if (!r.verified) return null;
    const { credential, credentialBackedUp } = r.registrationInfo;
    const key = b64(credential.publicKey);
    // 65 bytes of key plus the id must fit in the 256 the account contract allows.
    if (point(key).length !== 65 || fromB64(credential.id).length > 190 || fromB64(credential.id).length < 12) return null;
    return { credential_id: credential.id, public_key: key, counter: credential.counter, transports: credential.transports ?? [], synced: credentialBackedUp };
  } catch (e) {
    console.warn("passkey creation refused:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** The new use count, or null for anything that doesn't check out. */
export async function checkAssertion(
  response: AuthenticationResponseJSON, challenge: string, key: Pick<Passkey, "credential_id" | "public_key" | "counter">,
): Promise<number | null> {
  try {
    const { origin, rpId } = site();
    if (response.id !== key.credential_id || embedded(response.response.clientDataJSON)) return null;
    const r = await verifyAuthenticationResponse({
      response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpId, requireUserVerification: true,
      credential: { id: key.credential_id, publicKey: fromB64(key.public_key), counter: key.counter },
    });
    return r.verified ? r.authenticationInfo.newCounter : null;
  } catch (e) {
    console.warn("passkey check refused:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** The 65-byte public key the account contract stores. */
export const point = (coseKey: string) => new Uint8Array(convertCOSEtoPKCS(fromB64(coseKey)));

const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
/**
 * Browsers give signatures as DER. The network wants r and s side by side, 32
 * bytes each, with s in the lower half.
 */
export function compactSignature(der: Uint8Array): Uint8Array {
  const bad = () => new Error("Malformed signature");
  if (der[0] !== 0x30 || der[1] !== der.length - 2) throw bad();
  let at = 2;
  const int = () => {
    if (der[at] !== 0x02) throw bad();
    const len = der[at + 1]!, body = der.subarray(at + 2, at + 2 + len);
    if (!len || len > 33 || body.length !== len || body[0]! & 0x80) throw bad();
    at += 2 + len;
    return BigInt(`0x${Buffer.from(body).toString("hex")}`);
  };
  const r = int(), s = int();
  if (at !== der.length || r < 1n || r >= N || s < 1n || s >= N) throw bad();
  const hex = (n: bigint) => n.toString(16).padStart(64, "0");
  return new Uint8Array(Buffer.from(hex(r) + hex(s > N / 2n ? N - s : s), "hex"));
}
