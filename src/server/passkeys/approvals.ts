import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import type { Job, Passkey } from "@/lib/types";
import { requireBusiness, requireSession, requireStaff } from "../auth";
import { audit, maybe, must, serviceDb, userDb } from "../db";
import {
  UserError, acceptWork, checkBalance, jobCustomer, limit, moveBalance, openAccount, payForJob, reportProblem,
} from "../jobs";
import { decideDispute, refundJob, staffMoney } from "../staff";
import { sponsor } from "../stellar/config";
import { queueTx, settle } from "../stellar/driver";
import { rehearse } from "../stellar/escrow";
import {
  type Call, acceptCall, addPasskeyCall, attach, disputeCall, fundCall, isSmart, prepare, removePasskeyCall, signerId,
} from "../stellar/smart-account";
import { wakeWorker } from "../worker";
import { issue, peek, take } from "./challenges";
import { checkCode, internalEmail, isInternalEmail, sendCode, stopRecovery } from "./flows";
import { activeKeys, checkKey } from "./keys";
import { checkPassword, openSession } from "./sessions";
import { requestOptions } from "./webauthn";

/**
 * Being signed in lets someone look around. Everything here needs more: a fresh
 * passkey signature (or the password, for people without a passkey) for this one
 * action. For money in a passkey account that signature covers the exact call,
 * and the network refuses anything else, whatever our server says. The escrow
 * contract and the spending rules still apply on top.
 */
export type Ask =
  | { kind: "pay"; job: string } | { kind: "accept"; job: string }
  | { kind: "report"; job: string; reason: string }
  | { kind: "move" | "password_off" | "stop_recovery" }
  | { kind: "add_passkey" | "remove_passkey"; passkey: string }
  | { kind: "recovery_email"; email: string }
  | { kind: "staff_payout"; job: string; refund: string; note: string }
  | { kind: "staff_refund"; job: string };

interface Stored { ask: Ask; amount: number; customer?: string; entry?: string; signer?: string; allowed: string[] }
type Proof = { passkey: AuthenticationResponseJSON } | { password: string };
export interface Result { message: string; job?: string; code?: string }

/** Row-level security decides: another business's job simply isn't found. */
export async function ownJob(id: string): Promise<{ job: Job; userId: string }> {
  const { user } = await requireBusiness();
  const job = (await maybe((await userDb()).from("jobs").select("*").eq("id", id).maybeSingle())) as Job | null;
  if (!job) throw new UserError("We couldn't find that job.");
  return { job, userId: user.id };
}

const callFor = (ask: Ask, job: Job, customer: string): Call =>
  ask.kind === "pay" ? fundCall(customer, job.id, BigInt(job.price)) : ask.kind === "accept" ? acceptCall(job.id) : disputeCall(customer, job.id);

async function ownKey(id: string, userId: string, status: Passkey["status"]): Promise<Passkey> {
  const k = (await maybe(serviceDb().from("passkeys").select("*").eq("id", id).eq("user_id", userId).eq("status", status).maybeSingle())) as Passkey | null;
  if (!k) throw new UserError("We couldn't find that passkey. Refresh the page and try again.");
  return k;
}

/** Checks that the action makes sense, then says exactly what needs signing. */
export async function begin(ask: Ask) {
  const { user, sessionId } = await requireSession();
  await limit(`approve:${user.id}`, 60, 3600);
  let keys = await activeKeys(user.id);
  const data: Stored = { ask, amount: 0, allowed: [] };
  let call: Call | null = null, account = "";

  if (ask.kind === "pay" || ask.kind === "accept" || ask.kind === "report") {
    const { job } = await ownJob(ask.job);
    const ok = { pay: ["awaiting_payment"], accept: ["review"], report: ["in_progress", "review"] }[ask.kind];
    if (!ok.includes(job.status)) throw new UserError("This job has moved on. Refresh the page to see where it stands.");
    data.customer = await jobCustomer(job, user.id);
    data.amount = job.price;
    if (ask.kind === "pay") await checkBalance(data.customer, job.price);
    if (isSmart(data.customer)) {
      account = await openAccount(user.id);
      if (account !== data.customer) throw new UserError("Only the person who paid for this job can do that.");
      call = callFor(ask, job, account);
    }
  } else if (ask.kind === "add_passkey") {
    account = await openAccount(user.id);
    call = addPasskeyCall(account, await ownKey(ask.passkey, user.id, "pending"));
  } else if (ask.kind === "remove_passkey") {
    const key = await ownKey(ask.passkey, user.id, "active");
    // Signed by one that stays, which shows it works before the other one goes.
    keys = keys.filter((k) => k.id !== key.id);
    if (!keys.length) throw new UserError("This is your only passkey. Add another one before you remove it.");
    account = await openAccount(user.id);
    const n = await signerId(account, key);
    data.signer = String(n);
    call = removePasskeyCall(account, n);
  } else if (ask.kind === "staff_payout" || ask.kind === "staff_refund") {
    await requireStaff("finance", "admin");
    if (ask.kind === "staff_payout") staffMoney(ask.refund);
  } else if (!keys.length) throw new UserError("Set up a passkey first.");

  let bytes = new Uint8Array(randomBytes(32));
  if (call) {
    const p = await prepare(account, call);
    data.entry = p.entry;
    bytes = new Uint8Array(p.digest);
  }
  data.allowed = keys.map((k) => k.id);
  const { id } = await issue("approve", { data, bytes, userId: user.id, sessionId });
  return { id, options: keys.length ? await requestOptions({ challenge: bytes, allow: keys }) : null };
}

export async function finish(id: string, proof: Proof): Promise<Result> {
  const { user, sessionId } = await requireSession();
  const c = await take<Stored>(id, "approve", sessionId);
  if (c.user_id !== user.id) throw new UserError("Please try again.");
  const { ask, entry } = c.data;
  let auth: string | undefined, keyId: string | undefined;
  if (c.data.allowed.length) {
    if (!("passkey" in proof)) throw new UserError("Please confirm with your passkey.");
    const key = (await activeKeys(user.id)).find((k) => k.credential_id === proof.passkey.id && c.data.allowed.includes(k.id));
    if (!key || !(await checkKey(key, proof.passkey, c.challenge))) throw new UserError("We couldn't confirm that passkey. Nothing has changed.");
    keyId = key.id;
    if (entry) auth = attach(entry, key, proof.passkey);
  } else {
    // No passkey on this account yet. A signed-in session alone still isn't enough.
    if (entry || !("password" in proof)) throw new UserError("Please confirm with your password.");
    await limit(`password:${user.id}`, 10, 900);
    if ((await checkPassword(user.email!, proof.password)) !== user.id) throw new UserError("That password isn't right.");
  }
  await audit(user.id, `approved.${ask.kind}`, "job" in ask ? ask.job : null, null, { by: c.data.allowed.length ? "passkey" : "password" });
  return carryOut(ask, c.data, { user, sessionId, auth, keyId, approval: c.id });
}

async function carryOut(ask: Ask, data: Stored, by: { user: { id: string; email?: string }; sessionId: string; auth?: string; keyId?: string; approval: string }): Promise<Result> {
  const { user, auth } = by, db = serviceDb();
  switch (ask.kind) {
    case "pay": case "accept": case "report": {
      const { job } = await ownJob(ask.job);
      if (job.price !== data.amount || (await jobCustomer(job, user.id)) !== data.customer) throw new UserError("This job has changed. Refresh the page and try again.");
      const signed = auth ? { customer: data.customer!, auth } : undefined;
      if (ask.kind === "pay") {
        const r = await payForJob(job, user.id, signed);
        wakeWorker(2);
        return { job: job.id, message: r === "paid" ? "Confirmed on testnet. The agents have started." : "Your payment is pending on testnet. This page updates by itself." };
      }
      if (signed) await mustWork(callFor(ask, job, signed.customer), signed.auth);
      if (ask.kind === "accept") {
        const r = await acceptWork(job, user.id, signed);
        if (r === "pending") wakeWorker();
        return { job: job.id, message: r === "paid" ? "Thank you. This job is complete." : "Got it. The payout is pending on testnet." };
      }
      await reportProblem(job, user.id, ask.reason, signed);
      return { job: job.id, message: "The job is paused and the test USDC stays in escrow." };
    }
    case "move": {
      const { business } = await requireBusiness();
      const r = await moveBalance(business.id, user.id, by.approval);
      return { message: r === "paid" ? "Done. It's all in one balance now." : "It's on its way. Refresh in a minute." };
    }
    case "add_passkey": case "remove_passkey": {
      const adding = ask.kind === "add_passkey", account = await openAccount(user.id);
      const key = await ownKey(ask.passkey, user.id, adding ? "pending" : "active");
      await mustWork(adding ? addPasskeyCall(account, key) : removePasskeyCall(account, Number(data.signer)), auth!);
      const tx = `passkey:${key.id}:${ask.kind}:${by.approval}`;
      await queueTx({
        key: tx, kind: ask.kind, source: sponsor().publicKey(), userId: user.id,
        params: { passkey: key.id, auth: auth!, ...(data.signer ? { signer: data.signer } : {}) },
      });
      const r = await settle(tx, randomUUID(), 45_000);
      if (r.status === "failed") throw new UserError("That didn't go through, so nothing has changed. Please try again.");
      if (r.status !== "confirmed") { wakeWorker(); return { message: "Almost done. Refresh this page in a minute." }; }
      return { message: adding ? "Passkey added. You can sign in with it now." : "Passkey removed. It can't be used here any more." };
    }
    case "recovery_email": {
      await limit(`mail:${user.id}`, 5, 3600);
      await sendCode(ask.email);
      const { id } = await issue("email-code", { data: { email: ask.email }, userId: user.id, sessionId: by.sessionId, minutes: 15 });
      return { code: id, message: `We've sent a 6-digit code to ${ask.email}.` };
    }
    case "password_off": {
      if (!user.email || isInternalEmail(user.email)) throw new UserError("Password sign-in is already off.");
      await openAccount(user.id); // never leave someone without a working way in
      const has = await maybe(db.from("recovery_emails").select("user_id").eq("user_id", user.id).maybeSingle());
      if (!has) await must(db.from("recovery_emails").insert({ user_id: user.id, email: user.email.toLowerCase() }).select("user_id"));
      const { error } = await db.auth.admin.updateUserById(user.id, { email: internalEmail(user.id), email_confirm: true, password: randomBytes(36).toString("base64url") });
      if (error) throw error;
      // Changing a password ends every session, this one too, so start this one again.
      await must(db.rpc("revoke_sessions", { p_user: user.id, p_except: await openSession(user.id, by.keyId!) }));
      await audit(user.id, "password.turned_off", null, null, {});
      return { message: "Done. From now on only your passkeys can sign in." };
    }
    case "staff_payout": case "staff_refund": {
      await requireStaff("finance", "admin");
      return { message: ask.kind === "staff_payout" ? await decideDispute(user.id, ask.job, ask.refund, ask.note) : await refundJob(user.id, ask.job) };
    }
    case "stop_recovery":
      if (!(await stopRecovery(user.id, "stopped by the owner"))) throw new UserError("That recovery has already gone through or was stopped. Check the passkeys listed here and remove any you don't know.");
      return { message: "Stopped. Your account stays as it was." };
  }
}

/** A last look before anything is written down. */
async function mustWork(call: Call, auth: string) {
  const problem = await rehearse(call, auth);
  if (problem) {
    console.error("approval refused by the network:", problem);
    throw new UserError("Your approval didn't go through, so nothing has changed. Please try again.");
  }
}

/** The second half of setting a recovery email: the code shows it is really theirs. */
export async function confirmEmail(id: string, code: string): Promise<Result> {
  const { user, sessionId } = await requireSession();
  await limit(`email-code:${id}`, 5, 1800);
  const c = await peek<{ email: string }>(id, "email-code", sessionId);
  if (!(await checkCode(c.data.email, code))) throw new UserError("That code isn't right, or it has expired.");
  await take(id, "email-code", sessionId);
  const { error } = await serviceDb().from("recovery_emails").upsert({ user_id: user.id, email: c.data.email, verified_at: new Date().toISOString() });
  if (error) throw error.code === "23505" ? new UserError("That email already belongs to another account. Use a different one.") : error;
  await audit(user.id, "recovery_email.changed", null, null, {});
  return { message: "Saved. We'll only use it if you lose your passkeys." };
}
