import "server-only";
import { TransactionBuilder, rpc } from "@stellar/stellar-sdk";
import type { ChainTx, TxKind } from "@/lib/types";
import { audit, maybe, must, serviceDb } from "../db";
import { NETWORK_PASSPHRASE, assertTestnet, rpcServer } from "./config";
import { PermanentError, buildAndSign, verifyOutcome } from "./escrow";

const LEASE_SECONDS = 75;
/** Public RPC servers forget transactions after a day or more. Stay well inside that. */
const MAX_UNKNOWN_MS = 20 * 3600_000;

export interface QueueInput {
  key: string; kind: TxKind; source: string; jobId?: string; businessId?: string; userId?: string; spendRequestId?: string;
  amount?: bigint; params?: Record<string, string>; dependsOn?: string;
}

/** Adds a transaction to the queue, or returns the one already there for this key. */
export async function queueTx(q: QueueInput): Promise<ChainTx> {
  const db = serviceDb();
  await maybe(db.from("chain_transactions").upsert({
    idempotency_key: q.key, kind: q.kind, source: q.source, job_id: q.jobId ?? null, business_id: q.businessId ?? null, user_id: q.userId ?? null,
    spend_request_id: q.spendRequestId ?? null, amount: (q.amount ?? 0n).toString(), params: q.params ?? {},
    depends_on: q.dependsOn ?? null,
  }, { onConflict: "idempotency_key", ignoreDuplicates: true }));
  return getTxByKey(q.key).then((t) => t!);
}

export async function getTxByKey(key: string): Promise<ChainTx | null> {
  return (await maybe(
    serviceDb().from("chain_transactions").select("*").eq("idempotency_key", key).maybeSingle(),
  )) as ChainTx | null;
}

/** A failed transaction never moved money, so the same row can be tried afresh. */
export async function requeueFailed(id: string, actor: string, params?: Record<string, string>): Promise<boolean> {
  const rows = (await must(serviceDb().from("chain_transactions").update({
    status: "queued", tx_hash: null, signed_xdr: null, expires_at: null, error: null, attempts: 0,
    run_after: new Date().toISOString(), ...(params ? { params } : {}),
  }).eq("id", id).eq("status", "failed").select("id,job_id,business_id"))) as ChainTx[];
  if (rows[0]) await audit(actor, "payment.requeued", rows[0].job_id, rows[0].business_id, { tx: id });
  return rows.length > 0;
}

/** Takes the next due transaction and moves it as far as it will go. */
export async function driveNext(worker: string, id?: string): Promise<ChainTx | null> {
  const db = serviceDb();
  const claimed = (await must(db.rpc("claim_chain_tx", {
    p_worker: worker, p_lease_seconds: LEASE_SECONDS, p_id: id ?? null,
  }))) as ChainTx[];
  const row = claimed[0];
  if (!row) return null;
  try {
    await assertTestnet();
    await advance(row);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (e instanceof PermanentError) await markFailed(row, message);
    else await release(row, { error: message.slice(0, 500), attempts: row.attempts + 1 }, backoff(row.attempts));
  }
  return (await must(db.from("chain_transactions").select("*").eq("id", row.id).single())) as ChainTx;
}

/** Works on one transaction (and whatever it waits for) until it is settled or time runs out. */
export async function settle(key: string, worker: string, budgetMs = 45_000): Promise<ChainTx> {
  const until = Date.now() + budgetMs;
  for (;;) {
    const tx = await getTxByKey(key);
    if (!tx) throw new Error(`No transaction for ${key}`);
    if (tx.status === "confirmed" || tx.status === "failed" || Date.now() > until) return tx;
    if (tx.depends_on) {
      const dep = (await must(
        serviceDb().from("chain_transactions").select("*").eq("id", tx.depends_on).single(),
      )) as ChainTx;
      if (dep.status === "failed") return dep;
      if (dep.status !== "confirmed") {
        if (!(await driveNext(worker, dep.id))) await sleep(1000);
        continue;
      }
    }
    if (!(await driveNext(worker, tx.id))) await sleep(1000);
  }
}

async function advance(row: ChainTx) {
  const server = rpcServer();
  let firstSend = false;
  if (row.status === "queued") {
    const signed = await buildAndSign(row);
    // Written down before it is sent. After a crash we can only ever re-send
    // this exact transaction, which the network will apply at most once.
    const saved = (await must(serviceDb().from("chain_transactions").update({
      status: "submitted", tx_hash: signed.hash, signed_xdr: signed.xdr, expires_at: signed.expiresAt.toISOString(),
      attempts: row.attempts + 1,
    }).eq("id", row.id).eq("worker", row.worker!).eq("status", "queued").select("*"))) as ChainTx[];
    if (!saved[0]) return; // another worker took over
    row = saved[0];
    firstSend = true;
  }

  const hash = row.tx_hash!;
  const expires = Date.parse(row.expires_at!) / 1000;
  const until = Date.now() + 25_000;
  let sent = false;
  for (;;) {
    const r = await server.getTransaction(hash);
    if (r.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      await verifyOutcome(row);
      await must(serviceDb().rpc("confirm_chain_tx", { p_id: row.id, p_ledger: r.ledger }));
      return;
    }
    if (r.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new PermanentError("The network rejected this transaction");
    }
    // Not found, and the network's own clock is past the deadline: it can never land.
    if (Number(r.latestLedgerCloseTime) > expires) {
      if (Date.now() - expires * 1000 > MAX_UNKNOWN_MS) {
        throw new PermanentError("Too old to look up. Check the escrow record before retrying");
      }
      await audit("system", "payment.expired", row.job_id, row.business_id, { tx: row.id, hash });
      return release(row, { status: "queued", tx_hash: null, signed_xdr: null, expires_at: null }, 1);
    }
    if (!sent) {
      const res = await server.sendTransaction(TransactionBuilder.fromXDR(row.signed_xdr!, NETWORK_PASSPHRASE));
      if (res.status === "ERROR" && firstSend) {
        // Refused at the door on its very first send, so it was never applied.
        return release(row, {
          status: "queued", tx_hash: null, signed_xdr: null, expires_at: null, error: "Refused on submission",
        }, backoff(row.attempts));
      }
      sent = res.status === "PENDING" || res.status === "DUPLICATE" || res.status === "ERROR";
    }
    if (Date.now() > until) return release(row, {}, 2);
    await sleep(1000);
  }
}

async function markFailed(row: ChainTx, error: string) {
  const db = serviceDb();
  await maybe(db.from("chain_transactions").update({ status: "failed", error: error.slice(0, 500), lease_until: null })
    .eq("id", row.id).eq("worker", row.worker!).neq("status", "confirmed"));
  await audit("system", `payment.${row.kind}.failed`, row.job_id, row.business_id, { tx: row.id, hash: row.tx_hash, error });
  // What was only waiting for this step can't happen now. The customer can start both again.
  await maybe(db.from("chain_transactions").update({ status: "failed", error: "An earlier step failed" })
    .eq("depends_on", row.id).eq("status", "queued").in("kind", ["fund", "announce_recovery", "cancel_recovery"]));
  if (row.kind === "add_passkey" || row.kind === "announce_recovery") {
    // The passkey never became part of the account, so it must not look as if it did.
    await maybe(db.from("passkeys").update({ status: "removed" }).eq("id", row.params.passkey!).in("status", ["pending", "waiting"]));
    if (row.params.recovery) await maybe(db.from("recoveries").update({ status: "cancelled", ended_at: new Date().toISOString() }).eq("id", row.params.recovery).eq("status", "waiting"));
  }
  if (row.kind === "spend") {
    await maybe(db.from("spend_requests").update({ status: "denied", cfo_reason: `Escrow refused: ${error}` })
      .eq("id", row.spend_request_id!).eq("status", "approved"));
  } else if (row.job_id && row.kind !== "fund" && row.kind !== "create_job" && !(row.kind === "accept" && row.params.auth)) {
    // The customer can retry their own payment. Anything else needs a person.
    await maybe(db.from("jobs").update({ needs_help: true }).eq("id", row.job_id));
  }
}

async function release(row: ChainTx, patch: Partial<ChainTx>, waitSeconds: number) {
  await maybe(serviceDb().from("chain_transactions").update({
    ...patch, lease_until: null, run_after: new Date(Date.now() + waitSeconds * 1000).toISOString(),
  }).eq("id", row.id).eq("worker", row.worker!).neq("status", "confirmed"));
}

const backoff = (attempts: number) => Math.min(300, 3 * 2 ** attempts);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
