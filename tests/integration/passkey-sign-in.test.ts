import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { getUser } from "@/server/auth";
import { must, serviceDb } from "@/server/db";
import { openAccount } from "@/server/jobs";
import * as flows from "@/server/passkeys/flows";
import { activeKeys } from "@/server/passkeys/keys";
import { controls } from "@/server/stellar/smart-account";
import { Authenticator } from "../support/authenticator";
import { Browser, as } from "../support/browser";
import { type Person, ip, isCheck, isCreate, signIn, signUp } from "../support/people";

const db = serviceDb();

describe("signing up and in", () => {
  let ada: Person;
  beforeAll(async () => { ada = await signUp(); });

  it("creates a real session and an account only the passkey controls", async () => {
    expect((await as(ada.browser, getUser))?.id).toBe(ada.userId);
    const address = await openAccount(ada.userId);
    expect(address).toMatch(/^C/);
    const [key] = await activeKeys(ada.userId);
    expect(await controls(address, key!)).toBe(true);
    const stored = JSON.stringify(await must(db.from("passkeys").select("*").eq("user_id", ada.userId)));
    expect(stored).not.toMatch(/secret|private/i);
    expect(ada.email).toMatch(/\.invalid$/);
  });

  it("lets the same passkey back in from another browser", async () => {
    const b = new Browser();
    expect(await signIn(b, ada.device)).toMatchObject({ step: "done", next: "/app" });
    expect((await as(b, getUser))?.id).toBe(ada.userId);
  });

  it("refuses a passkey it doesn't know", async () => {
    await expect(signIn(new Browser(), new Authenticator())).rejects.toThrow("isn't linked");
  });

  it("refuses an answer used twice, even at the same moment", async () => {
    const b = new Browser();
    await as(b, async () => {
      const s = isCheck(await flows.startSignIn(ip())), answer = ada.device.get(s.options);
      const all = await Promise.allSettled([1, 2, 3].map(() => flows.signIn(s.id, answer)));
      expect(all.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      await expect(flows.signIn(s.id, answer)).rejects.toThrow("already used");
    });
  });

  it("refuses an answer carried to another browser, or given too late", async () => {
    const s = isCheck(await as(new Browser(), () => flows.startSignIn(ip())));
    await expect(as(new Browser(), () => flows.signIn(s.id, ada.device.get(s.options)))).rejects.toThrow("already used");
    const b = new Browser(), t = isCheck(await as(b, () => flows.startSignIn(ip())));
    await must(db.from("challenges").update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq("id", t.id).select("id"));
    await expect(as(b, () => flows.signIn(t.id, ada.device.get(t.options)))).rejects.toThrow("too long");
  });

  it.each([
    ["another website", { origin: "https://bizmate.example" }], ["another site's passkey space", { rpId: "example.com" }],
    ["no face, finger or PIN check", { flags: 0x01 }], ["a page framed by someone else", { crossOrigin: true }],
  ])("refuses an answer made on %s", async (_, wrong) => {
    const b = new Browser(), s = isCheck(await as(b, () => flows.startSignIn(ip())));
    await expect(as(b, () => flows.signIn(s.id, ada.device.get(s.options, wrong)))).rejects.toThrow("couldn't confirm");
    expect(await as(b, getUser)).toBeNull();
  });

  it("refuses someone else's signature under a known passkey's name", async () => {
    const b = new Browser(), s = isCheck(await as(b, () => flows.startSignIn(ip()))), forged = new Authenticator().get(s.options);
    const id = ada.device.id.toString("base64url");
    await expect(as(b, () => flows.signIn(s.id, { ...forged, id, rawId: id }))).rejects.toThrow("couldn't confirm");
  });

  it("notices a copied passkey by its use count", async () => {
    const browser = new Browser(), device = new Authenticator(undefined, true);
    await as(browser, async () => {
      const a = isCreate(await flows.startSignUp("Count", ip())), c = isCheck(await flows.created(a.id, device.create(a.options)));
      await flows.firstUse(c.id, device.get(c.options));
    });
    await signIn(new Browser(), device);
    device.counter = 0;
    await expect(signIn(new Browser(), device)).rejects.toThrow("couldn't confirm");
  });

  it("needs the new passkey to sign before an account exists", async () => {
    const b = new Browser(), d = new Authenticator();
    await as(b, async () => {
      const a = isCreate(await flows.startSignUp("Half", ip())), c = isCheck(await flows.created(a.id, d.create(a.options)));
      await expect(flows.firstUse(c.id, new Authenticator().get(c.options))).rejects.toThrow("couldn't confirm");
    });
    expect(await must(db.from("passkeys").select("id").eq("credential_id", d.id.toString("base64url")))).toHaveLength(0);
  });
});

describe("sessions", () => {
  it("end after their limit, after being idle, and when signed out from elsewhere", async () => {
    const p = await signUp("Sess"), set = (patch: object) => must(db.from("sessions").update(patch).eq("user_id", p.userId).select("id"));
    const live = async () => (await as(p.browser, getUser)) !== null;
    expect(await live()).toBe(true);
    await set({ expires_at: new Date(Date.now() - 1000).toISOString() });
    expect(await live()).toBe(false);
    await set({ expires_at: new Date(Date.now() + 9e6).toISOString(), last_seen_at: new Date(Date.now() - 4 * 86_400_000).toISOString() });
    expect(await live()).toBe(false);
    await set({ last_seen_at: new Date().toISOString() });
    expect(await live()).toBe(true);
    await db.rpc("revoke_sessions", { p_user: p.userId });
    expect(await live()).toBe(false);
  });

  it("can't be had by going to the auth server directly", async () => {
    const p = await signUp("Direct");
    const link = await db.auth.admin.generateLink({ type: "magiclink", email: p.email });
    const raw = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    expect((await raw.auth.verifyOtp({ type: "magiclink", token_hash: link.data.properties!.hashed_token })).error).toBeNull();
    expect((await raw.from("businesses").select("id")).data).toEqual([]);
    expect((await raw.from("profiles").select("id")).data).toEqual([]);
    for (const t of ["passkeys", "smart_accounts", "challenges", "sessions", "recovery_emails", "recoveries"]) {
      expect((await raw.from(t).select("*")).error, t).not.toBeNull();
    }
    expect((await raw.rpc("link_first_passkey", {})).error).not.toBeNull();
    expect((await raw.rpc("take_challenge", { p_id: randomUUID(), p_purpose: "x", p_browser_hash: "x" })).error).not.toBeNull();
  });
});
