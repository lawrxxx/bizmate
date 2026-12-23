import { beforeAll, describe, expect, it } from "vitest";
import { must, serviceDb } from "@/server/db";
import { acceptWork, payForJob, reportProblem } from "@/server/jobs";
import { begin, finish } from "@/server/passkeys/approvals";
import { activeKeys } from "@/server/passkeys/keys";
import { operator, sponsor } from "@/server/stellar/config";
import { getTxByKey, queueTx, settle } from "@/server/stellar/driver";
import { readJob } from "@/server/stellar/escrow";
import { usdcBalance } from "@/server/stellar/wallets";
import { Browser, as } from "../support/browser";
import { acceptedJob, getJob } from "../support/fixtures";
import { type Person, approve, signIn, signUp, topUp } from "../support/people";

const db = serviceDb();

describe("paying", () => {
  let p: Person, account: string;
  beforeAll(async () => { p = await signUp("Pay"); account = await topUp(p); });

  it("takes a signed payment into the job's escrow, then releases it with a second signature", async () => {
    const job = await acceptedJob(p.c), before = await usdcBalance(account);
    expect((await approve(p, { kind: "pay", job: job.id })).message).toContain("Confirmed on testnet");
    expect(before - (await usdcBalance(account))).toBe(BigInt(job.price));
    expect(await readJob(job.id)).toMatchObject({ status: "Funded", customer: account });
    expect(await getJob(job.id)).toMatchObject({ status: "in_progress", customer_address: account });
    expect((await getTxByKey(`job:${job.id}:fund`))!.source).toBe(sponsor().publicKey()); // the fee is ours

    await db.from("tasks").update({ status: "done" }).eq("job_id", job.id);
    await db.rpc("deliver_job", { p_job: job.id });
    await queueTx({ key: `job:${job.id}:deliver`, kind: "deliver", source: operator().publicKey(), jobId: job.id, businessId: p.businessId });
    await settle(`job:${job.id}:deliver`, "test");
    await db.from("jobs").update({ status: "review", delivered_at: new Date().toISOString() }).eq("id", job.id);
    expect((await approve(p, { kind: "accept", job: job.id })).message).toContain("complete");
    expect(await readJob(job.id)).toMatchObject({ status: "Settled" });
  });

  it("does nothing on a signed-in session alone", async () => {
    const job = await acceptedJob(p.c);
    await expect(payForJob(job, p.userId)).rejects.toThrow("need your passkey");
    await expect(acceptWork(job, p.userId)).rejects.toThrow("need your passkey");
    await expect(reportProblem(job, p.userId, "Something is wrong here")).rejects.toThrow("need your passkey");
    const b = await as(p.browser, () => begin({ kind: "pay", job: job.id }));
    await expect(as(p.browser, () => finish(b.id, { password: "a-long-password" }))).rejects.toThrow("passkey");
    expect(await getTxByKey(`job:${job.id}:fund`)).toBeNull();
  });

  it("won't let a signature for one job pay for another", async () => {
    const [a, b] = [await acceptedJob(p.c), await acceptedJob(p.c)];
    const x = await as(p.browser, () => begin({ kind: "pay", job: a.id }));
    const signed = p.device.get(x.options!);
    const y = await as(p.browser, () => begin({ kind: "pay", job: b.id }));
    await expect(as(p.browser, () => finish(y.id, { passkey: signed }))).rejects.toThrow("couldn't confirm");
    // Even a server that tried to reuse it is stopped by the network.
    const row = (await must(db.from("challenges").select("data").eq("id", x.id).single())) as { data: { entry: string } };
    const { attach } = await import("@/server/stellar/smart-account");
    const auth = attach(row.data.entry, (await activeKeys(p.userId))[0]!, signed), before = await usdcBalance(account);
    await expect(payForJob(b, p.userId, { customer: account, auth })).rejects.toThrow("nothing was taken");
    expect(await usdcBalance(account)).toBe(before);
  });

  it("won't take an approval from another session of the same person", async () => {
    const job = await acceptedJob(p.c), other = new Browser();
    await signIn(other, p.device);
    const b = await as(p.browser, () => begin({ kind: "pay", job: job.id }));
    await expect(as(other, () => finish(b.id, { passkey: p.device.get(b.options!) }))).rejects.toThrow("already used");
  });

  it("won't pay for, or show, someone else's job", async () => {
    const job = await acceptedJob(p.c), thief = await signUp("Thief");
    await expect(approve(thief, { kind: "pay", job: job.id })).rejects.toThrow("couldn't find");
  });

  it("pauses a job when the customer reports a problem", async () => {
    const job = await acceptedJob(p.c);
    await approve(p, { kind: "pay", job: job.id });
    expect((await approve(p, { kind: "report", job: job.id, reason: "The report is missing a page" })).message).toContain("paused");
    expect((await getTxByKey(`job:${job.id}:dispute`))!.status).toBe("confirmed");
    expect(await readJob(job.id)).toMatchObject({ status: "Disputed" });
  });
});
