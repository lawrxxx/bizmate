import type { CDPSession, Page } from "@playwright/test";

/** Gives a page a phone-like passkey device. Chromium signs with it for real; only the fingerprint is pretend. */
export async function device(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const add = () => cdp.send("WebAuthn.addVirtualAuthenticator", { options: {
    protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
  } });
  const { authenticatorId } = await add();
  return { cdp, id: authenticatorId, add };
}
/** Copies the passkeys to another browser, the way a password manager would. */
export async function sync(from: { cdp: CDPSession; id: string }, to: { cdp: CDPSession; id: string }) {
  const { credentials } = await from.cdp.send("WebAuthn.getCredentials", { authenticatorId: from.id });
  for (const credential of credentials) await to.cdp.send("WebAuthn.addCredential", { authenticatorId: to.id, credential });
}
