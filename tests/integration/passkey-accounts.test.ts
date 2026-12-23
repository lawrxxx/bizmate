import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getUser } from "@/server/auth";
import { must, serviceDb } from "@/server/db";
import { moveBalance, openAccount } from "@/server/jobs";
import { begin, finish } from "@/server/passkeys/approvals";
import { activeKeys } from "@/server/passkeys/keys";
import { readJob } from "@/server/stellar/escrow";
import { controls } from "@/server/stellar/smart-account";
import { usdcBalance } from "@/server/stellar/wallets";
import { Authenticator } from "../support/authenticator";
import { Browser, as } from "../support/browser";
import { acceptedJob, fundWallet, newCustomer } from "../support/fixtures";
import { type Person, approve, signIn, signUp } from "../support/people";

const db = serviceDb();

describe("more than one passkey", () => {
  const another = async (p: Person, d: Authenticator) => {
    const { anotherCreated, startAnother } = await import("@/app/actions/passkeys");
    return as(p.browser, async () => {
      const s = await startAnother();
      if ("error" in s) throw new Error(s.error);
      const r = await anotherCreated(s.id, d.create(s.options));
      if ("error" in r) throw new Error(r.error);
      return r.passkey;
    });
  };
  it("adds one only with a signature from an existing one, and removes the old one", async () => {
    const p = await signUp("Multi"), phone = new Authenticator();
    const id = await another(p, phone);
    await expect(signIn(new Browser(), phone)).rejects.toThrow("never finished");
    const b = await as(p.browser, () => begin({ kind: "add_passkey", passkey: id }));
    await expect(as(p.browser, () => finish(b.id, { passkey: phone.get(b.options!) }))).rejects.toThrow("couldn't confirm");

    expect((await approve(p, { kind: "add_passkey", passkey: id })).message).toContain("added");
    const second = new Browser();
    await signIn(second, phone);
    const first = (await activeKeys(p.userId)).find((k) => k.id !== id)!;
    // The one being removed can't vouch for its own removal: the one that stays has to.
    await expect(approve(p, { kind: "remove_passkey", passkey: first.id })).rejects.toThrow("couldn't confirm");
    expect((await approve({ browser: second, device: phone }, { kind: "remove_passkey", passkey: first.id })).message).toContain("removed");
    expect(await as(p.browser, getUser)).toBeNull();
    await expect(signIn(new Browser(), p.device)).rejects.toThrow("isn't linked");
    expect(await controls(await openAccount(p.userId), first)).toBe(false);
    await expect(approve({ browser: second, device: phone }, { kind: "remove_passkey", passkey: id })).rejects.toThrow("only passkey");
  });
});

describe("people who sign in by email", () => {
  it("keep their jobs and money when they add a passkey, and can move the balance over", async () => {
    const c = await newCustomer("legacy"), browser = new Browser(), device = new Authenticator();
    const wallet = await fundWallet(c, 200_000_000n), old = await acceptedJob(c);
    const { signIn: emailSignIn } = await import("@/app/actions/account");
    const form = new FormData(); form.set("email", c.email); form.set("password", "a-long-password");
    await as(browser, () => emailSignIn({}, form));
    expect((await as(browser, getUser))?.id).toBe(c.userId);

    // Without a passkey, the password is asked for again before money moves.
    const b = await as(browser, () => begin({ kind: "pay", job: old.id }));
    expect(b.options).toBeNull();
    await expect(as(browser, () => finish(b.id, { password: "wrong-password" }))).rejects.toThrow("isn't right");
    const b2 = await as(browser, () => begin({ kind: "pay", job: old.id }));
    expect((await as(browser, () => finish(b2.id, { password: "a-long-password" }))).message).toContain("Confirmed on testnet");

    const link = await import("@/app/actions/passkeys");
    await as(browser, async () => {
      expect(await link.startLink("wrong-password")).toMatchObject({ error: expect.stringContaining("password") });
      const a = await link.startLink("a-long-password");
      if (!("step" in a) || a.step !== "create") throw new Error(JSON.stringify(a));
      const k = await link.created(a.id, device.create(a.options), true);
      if (!("step" in k) || k.step !== "check") throw new Error(JSON.stringify(k));
      expect(await link.firstUse(k.id, device.get(k.options), true)).toMatchObject({ step: "done" });
    });
    expect((await as(browser, getUser))?.id).toBe(c.userId);
    const back = new Browser();
    await signIn(back, device);
    expect((await as(back, getUser))?.id).toBe(c.userId); // same person, same business

    // The job already paid for stays with the old balance and still works.
    expect((await approve({ browser: back, device }, { kind: "report", job: old.id, reason: "Changed my mind about this" })).message).toContain("paused");
    expect(await readJob(old.id)).toMatchObject({ customer: wallet.address, status: "Disputed" });

    const left = await usdcBalance(wallet.address);
    expect(left).toBeGreaterThan(0n);
    await approve({ browser: back, device }, { kind: "move" });
    expect(await usdcBalance(await openAccount(c.userId))).toBe(left);
    await expect(moveBalance(c.businessId, c.userId, randomUUID())).rejects.toThrow("nothing left");

    // Email still works until they turn it off.
    await as(new Browser(), async () => { await emailSignIn({}, form); expect((await getUser())?.id).toBe(c.userId); });
    await approve({ browser: back, device }, { kind: "password_off" });
    expect(await as(new Browser(), () => emailSignIn({}, form))).toMatchObject({ error: expect.stringContaining("don't match") });
    expect((await as(back, getUser))?.id).toBe(c.userId);
    expect(await as(browser, getUser)).toBeNull();
    expect(((await must(db.from("recovery_emails").select("email").eq("user_id", c.userId).single())) as { email: string }).email).toBe(c.email);
  });
});
