import "server-only";
import { createHash } from "node:crypto";
import {
  Account, Address, BASE_FEE, Contract, Keypair, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import type { ChainTx } from "@/lib/types";
import { stellarEnv } from "../env";
import { NETWORK_PASSPHRASE, arbiter, operator, rpcServer, spender, testFloat, usdc } from "./config";
import { customerKeypair } from "./wallets";

/** Mirrors the Error enum in contracts/escrow/src/lib.rs. */
export const CONTRACT_ERRORS: Record<number, string> = {
  1: "JobExists", 2: "JobNotFound", 3: "InvalidAmount", 4: "InvalidLimits", 5: "InvalidDeadline", 6: "WrongStatus",
  7: "PaymentExists", 8: "PaymentNotFound", 9: "PaymentAlreadyReturned", 10: "PayeeNotAllowed",
  11: "OverPaymentLimit", 12: "OverSpendLimit", 13: "NotAllowed", 14: "TooEarly", 15: "Paused",
};
export const CHAIN_STATUS = ["AwaitingFunds", "Funded", "Delivered", "Disputed", "Settled", "Refunded"] as const;

/** Ids on chain are one-way hashes, so nothing public points back to a customer. */
const hash32 = (label: string, id: string) => createHash("sha256").update(`bizmate:${label}:${id}`).digest();
export const chainJobId = (jobId: string) => hash32("job", jobId);
export const chainPaymentId = (requestId: string) => hash32("payment", requestId);

const bytes = (b: Buffer) => xdr.ScVal.scvBytes(b);
const addr = (a: string) => new Address(a).toScVal();
const i128 = (n: bigint | number | string) => nativeToScVal(BigInt(n), { type: "i128" });
const u64 = (n: bigint | number | string) => nativeToScVal(BigInt(n), { type: "u64" });

const escrow = () => new Contract(stellarEnv.read().ESCROW_CONTRACT_ID);

function need(v: string | null | undefined, what: string): string {
  if (!v) throw new PermanentError(`Transaction is missing ${what}`);
  return v;
}

/** Will fail the same way every time, so retrying is pointless. */
export class PermanentError extends Error {}

/**
 * Turns a queued row into the one operation it stands for, and picks the only
 * key allowed to sign it.
 */
async function plan(row: ChainTx): Promise<{ signer: Keypair; op: xdr.Operation }> {
  const c = escrow();
  const job = () => bytes(chainJobId(need(row.job_id, "a job")));
  const payment = () => bytes(chainPaymentId(need(row.spend_request_id, "a spend request")));
  const customer = () => customerKeypair(need(row.business_id, "a business"));
  const p = row.params;
  switch (row.kind) {
    case "top_up": {
      const float = testFloat();
      if (!float) throw new PermanentError("No test-money account is set up");
      const { toDecimalString } = await import("@/lib/money");
      return {
        signer: float,
        op: Operation.payment({
          destination: need(p.to, "a destination"), asset: usdc(), amount: toDecimalString(BigInt(row.amount)),
        }),
      };
    }
    case "create_job":
      return {
        signer: operator(),
        op: c.call("create_job", job(), addr(need(p.customer, "a customer")), i128(need(p.amount, "an amount")),
          i128(need(p.spend_limit, "a limit")), i128(need(p.payment_limit, "a limit")),
          u64(need(p.deadline, "a deadline")), u64(need(p.review_seconds, "a review period"))),
      };
    case "fund": return { signer: await customer(), op: c.call("fund", job(), i128(row.amount)) };
    case "spend":
      return { signer: operator(), op: c.call("spend", job(), payment(), addr(need(p.to, "a payee")), i128(row.amount)) };
    case "return_payment": return { signer: spender(), op: c.call("return_payment", payment()) };
    case "deliver": return { signer: operator(), op: c.call("deliver", job()) };
    case "accept": return { signer: await customer(), op: c.call("accept", job()) };
    case "dispute": {
      const signer = row.source === operator().publicKey() ? operator() : await customer();
      return { signer, op: c.call("dispute", job(), addr(signer.publicKey())) };
    }
    case "resolve": return { signer: arbiter(), op: c.call("resolve", job(), i128(need(p.to_customer, "a split"))) };
    case "refund": return { signer: operator(), op: c.call("refund", job()) };
    case "service_payment": throw new PermanentError("Service payments are sent by the outside service");
  }
}

export interface SignedTx { hash: string; xdr: string; expiresAt: Date }

export async function buildAndSign(row: ChainTx): Promise<SignedTx> {
  const { signer, op } = await plan(row);
  if (signer.publicKey() !== row.source) throw new PermanentError("Signer does not match the queued transaction");
  const server = rpcServer();
  const account = await server.getAccount(signer.publicKey());
  const maxTime = Math.floor(Date.now() / 1000) + 60;
  const draft = new TransactionBuilder(account, {
    fee: String(Number(BASE_FEE) * 100), networkPassphrase: NETWORK_PASSPHRASE, timebounds: { minTime: 0, maxTime },
  }).addOperation(op).build();
  let tx = draft;
  if (row.kind !== "top_up") {
    const sim = await server.simulateTransaction(draft);
    if (rpc.Api.isSimulationError(sim)) throw new PermanentError(explain(sim.error));
    if (rpc.Api.isSimulationRestore(sim)) throw new PermanentError("Archived contract data needs restoring first");
    tx = rpc.assembleTransaction(draft, sim).build();
  }
  tx.sign(signer);
  return { hash: Buffer.from(tx.hash()).toString("hex"), xdr: tx.toXDR(), expiresAt: new Date(maxTime * 1000) };
}

export function explain(error: string): string {
  const id = stellarEnv.read().ESCROW_CONTRACT_ID;
  const code = /Error\(Contract, #(\d+)\)/.exec(error);
  if (!code) return error.slice(0, 400);
  // The token has its own numbering. Its #10 is "balance too low", but in our
  // contract #10 is a payee problem, so look at which contract raised it.
  const first = error.slice(error.indexOf("Event log"));
  if (code[1] === "10" && /balance is not sufficient|resulting balance|insufficient/i.test(first)) return "InsufficientBalance";
  return CONTRACT_ERRORS[Number(code[1])] ?? `Contract ${id.slice(0, 4)} error ${code[1]}`;
}

export interface OnChainJob {
  amount: bigint; spent: bigint; spend_limit: bigint; payment_limit: bigint; customer: string;
  status: (typeof CHAIN_STATUS)[number]; deadline: bigint; review_ends: bigint;
}

async function view(method: string, ...args: xdr.ScVal[]): Promise<unknown> {
  const source = new Account(operator().publicKey(), "0");
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(escrow().call(method, ...args)).setTimeout(30).build();
  const sim = await rpcServer().simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new PermanentError(explain(sim.error));
  return sim.result ? scValToNative(sim.result.retval) : null;
}

export async function readJob(jobId: string): Promise<OnChainJob | null> {
  try {
    const j = (await view("get_job", bytes(chainJobId(jobId)))) as Omit<OnChainJob, "status"> & { status: number };
    return { ...j, status: CHAIN_STATUS[j.status]! };
  } catch (e) {
    if (e instanceof PermanentError && e.message === "JobNotFound") return null;
    throw e;
  }
}

export interface Transfer { hash: string; ledger: number }

/** USDC transfers seen on chain between two accounts for an exact amount. */
export async function findTransfers(from: string, to: string, amount: bigint, startLedger: number): Promise<Transfer[]> {
  const topic = (v: xdr.ScVal) => v.toXDR("base64");
  const res = await rpcServer().getEvents({
    startLedger,
    filters: [{
      type: "contract", contractIds: [usdc().contractId(NETWORK_PASSPHRASE)],
      topics: [[topic(nativeToScVal("transfer", { type: "symbol" })), topic(addr(from)), topic(addr(to)), "*"]],
    }],
    limit: 200,
  });
  return res.events
    .filter((e) => {
      const v = scValToNative(e.value) as bigint | { amount: bigint };
      return (typeof v === "bigint" ? v : v.amount) === amount;
    })
    .map((e) => ({ hash: e.txHash, ledger: e.ledger }));
}
