import { afterEach, describe, expect, it, vi } from "vitest";
import { sendReset, signIn, signUp } from "@/app/actions/account";
import { beginApproval, confirmRecoveryEmail, recoverWithCode, startRecovery } from "@/app/actions/passkeys";
import { randomUUID } from "node:crypto";

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const who = { full_name: "Eve", email: `eve-${randomUUID()}@test.local`, password: "a-long-password" };

// The forms are hidden, but anyone can call a server action directly.
describe("with email turned off", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("the server refuses every email route", async () => {
    vi.stubEnv("EMAIL_SIGN_IN", "");
    for (const action of [signUp, signIn, sendReset]) expect(await action({}, form(who))).toMatchObject({ error: expect.stringMatching(/turned off/) });
    for (const r of [await startRecovery(who.email), await recoverWithCode(randomUUID(), "123456"), await confirmRecoveryEmail(randomUUID(), "123456"),
      await beginApproval({ kind: "recovery_email", email: who.email })]) expect(r).toMatchObject({ error: expect.stringMatching(/turned off/) });
  });
});
