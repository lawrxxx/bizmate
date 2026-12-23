import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getUser } from "@/server/auth";
import { must, serviceDb } from "@/server/db";
import { confirmEmail } from "@/server/passkeys/approvals";
import * as flows from "@/server/passkeys/flows";
import { getTxByKey, settle } from "@/server/stellar/driver";
import { addPasskeyCall } from "@/server/stellar/smart-account";
import { Authenticator } from "../support/authenticator";
import { Browser, as } from "../support/browser";
import { acceptedJob } from "../support/fixtures";
import { type Person, approve, codeFor, ip, isCheck, mails, signIn, signUp, topUp } from "../support/people";

const db = serviceDb();

describe("recovery", () => {
  const setEmail = async (p: Person) => {
    const email = `rec-${randomUUID().slice(0, 8)}@test.local`;
    const r = await approve(p, { kind: "recovery_email", email });
    await expect(as(p.browser, () => confirmEmail(r.code!, "000000"))).rejects.toThrow("isn't right");
    await as(p.browser, async () => confirmEmail(r.code!, await codeFor(email)));
    await fetch("http://localhost:8025/api/v1/messages", { method: "DELETE" });
    return email;
  };
  const recover = async (email: string, device: Authenticator) => {
    const b = new Browser();
    return as(b, async () => {
      const { id, send } = await flows.startRecovery(email, ip());
      await send();
      const a = await flows.recoverWithCode(id, await codeFor(email));
      if (a.step !== "create") return a;
      const c = isCheck(await flows.created(a.id, device.create(a.options)));
      return flows.firstUse(c.id, device.get(c.options));
    });
  };

  it("waits, and the network enforces the wait", async () => {
    const p = await signUp("Lost"), email = await setEmail(p), fresh = new Authenticator();
    const account = await topUp(p, 10_000_000n);
    const r = await recover(email, fresh);
    expect(r).toMatchObject({ step: "done", readyAt: expect.any(String) });
    const early = new Browser();
    await expect(signIn(early, fresh)).rejects.toThrow("You'll be able to sign in");
    expect(await as(early, getUser)).toBeNull();

    // Skipping our own check doesn't help: the account itself says no.
    const rec = (await must(db.from("recoveries").select("*").eq("user_id", p.userId).single())) as { id: string; passkey_id: string; ready_at: string };
    expect((await settle(`recovery:${rec.id}:announce`, "test")).status).toBe("confirmed");
    const { rehearse } = await import("@/server/stellar/escrow"), { unsignedApproval } = await import("@/server/stellar/smart-account");
    const key = (await must(db.from("passkeys").select("*").eq("id", rec.passkey_id).single())) as never;
    const call = addPasskeyCall(account, key);
    expect(await rehearse(call, await unsignedApproval(account, call))).not.toBeNull();

    await new Promise((res) => setTimeout(res, Math.max(0, Date.parse(rec.ready_at) - Date.now()) + 500));
    const b = new Browser();
    expect(await signIn(b, fresh)).toMatchObject({ next: "/app" });
    expect((await as(b, getUser))?.id).toBe(p.userId);
    expect(await as(p.browser, getUser)).toBeNull(); // whoever was in before is out
    const job = await acceptedJob(p.c);
    await expect(approve({ browser: b, device: fresh }, { kind: "pay", job: job.id })).rejects.toThrow("Your balance is 1.00 test USDC");
  }, 110_000);

  it("stops when the owner signs in, for good", async () => {
    const p = await signUp("Owner"), email = await setEmail(p), thief = new Authenticator();
    await recover(email, thief);
    await signIn(new Browser(), p.device);
    const rec = (await must(db.from("recoveries").select("*").eq("user_id", p.userId).single())) as { id: string; status: string };
    expect(rec.status).toBe("cancelled");
    await expect(signIn(new Browser(), thief)).rejects.toThrow("isn't linked");
    const cancel = await getTxByKey(`recovery:${rec.id}:cancel`), announce = await getTxByKey(`recovery:${rec.id}:announce`);
    if (cancel) expect((await settle(cancel.idempotency_key, "test")).status).toBe("confirmed");
    else expect(announce!.status).toBe("failed"); // it was stopped before it was ever announced
  });

  it("says the same for an address nobody uses, and sends nothing", async () => {
    const nobody = `nobody-${randomUUID().slice(0, 8)}@test.local`;
    await as(new Browser(), async () => {
      const { id, send } = await flows.startRecovery(nobody, ip());
      await send();
      expect((await mails(nobody)).messages).toHaveLength(0);
      await expect(flows.recoverWithCode(id, "123456")).rejects.toThrow("That code isn't right");
    });
  });

  it("stops guessing after a few tries", async () => {
    const p = await signUp("Guess"), email = await setEmail(p);
    await as(new Browser(), async () => {
      const { id } = await flows.startRecovery(email, ip());
      for (let i = 0; i < 5; i++) await expect(flows.recoverWithCode(id, "111111")).rejects.toThrow("isn't right");
      await expect(flows.recoverWithCode(id, "111111")).rejects.toThrow("a lot of tries");
    });
  });
});
