import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { getUser } from "@/server/auth";
import { must, serviceDb } from "@/server/db";
import { openAccount } from "@/server/jobs";
import { type Ask, begin, finish } from "@/server/passkeys/approvals";
import * as flows from "@/server/passkeys/flows";
import { testFloat } from "@/server/stellar/config";
import { queueTx, settle } from "@/server/stellar/driver";
import { Authenticator } from "./authenticator";
import { Browser, as } from "./browser";
import type { Customer } from "./fixtures";

const db = serviceDb();
export const ip = () => randomUUID();
export const isCreate = (s: flows.Step) => { if (s.step !== "create") throw new Error(s.step); return s; };
export const isCheck = (s: flows.Step) => { if (s.step !== "check") throw new Error(s.step); return s; };

export async function signUp(name = "Ada") {
  const browser = new Browser(), device = new Authenticator();
  await as(browser, async () => {
    const a = isCreate(await flows.startSignUp(name, ip()));
    const b = isCheck(await flows.created(a.id, device.create(a.options)));
    expect(await flows.firstUse(b.id, device.get(b.options))).toMatchObject({ step: "done", next: "/onboarding" });
  });
  const user = await as(browser, getUser);
  const businessId = (await must(db.rpc("create_business", { p_user: user!.id, p: { name: `${name} Ltd`, industry: "Bakery" } }))) as string;
  const c = { client: null as never, email: user!.email!, userId: user!.id, businessId } satisfies Customer;
  return { browser, device, ...c, c };
}
export type Person = Awaited<ReturnType<typeof signUp>>;
export const signIn = (b: Browser, d: Authenticator) => as(b, async () => {
  const s = isCheck(await flows.startSignIn(ip()));
  return flows.signIn(s.id, d.get(s.options));
});
export const approve = (p: { browser: Browser; device: Authenticator }, ask: Ask) => as(p.browser, async () => {
  const b = await begin(ask);
  return finish(b.id, { passkey: p.device.get(b.options!) });
});
export async function topUp(p: Person, amount = 200_000_000n) {
  const to = await openAccount(p.userId), key = `test:${randomUUID()}`;
  await queueTx({ key, kind: "top_up", source: testFloat()!.publicKey(), businessId: p.businessId, amount, params: { to } });
  expect((await settle(key, "test")).status).toBe("confirmed");
  return to;
}
export const mails = async (to: string) => (await (await fetch(`http://localhost:8025/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json()) as { messages: { ID: string }[] };
export async function codeFor(to: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const { messages } = await mails(to);
    if (messages[0]) {
      const m = (await (await fetch(`http://localhost:8025/api/v1/message/${messages[0].ID}`)).json()) as { HTML: string };
      return /\b(\d{6})\b/.exec(m.HTML.replace(/<[^>]+>/g, " "))![1]!;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no mail for ${to}`);
}

