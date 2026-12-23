import "server-only";
import { randomBytes } from "node:crypto";
import { Account, Address, BASE_FEE, Contract, Networks, TransactionBuilder, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { escrowError } from "@/lib/escrow-errors";
import { type AttemptAnswer, type AttemptId, GUARD_JOB as g } from "@/lib/guard-job";
import { parseUsdc } from "@/lib/money";

// Reads public testnet with no keys and no settings, so it works on any copy of the app.
const server = new rpc.Server("https://soroban-testnet.stellar.org", { timeout: 10_000 });
const KEEP_MS = 20_000;
const recent = new Map<AttemptId, { at: number; answer: Promise<AttemptAnswer> }>();

const bytes = (hex: string) => xdr.ScVal.scvBytes(Buffer.from(hex, "hex"));
const spend = (to: string, amount: string, payment = randomBytes(32).toString("hex")) =>
  ["spend", bytes(g.job), bytes(payment), new Address(to).toScVal(), nativeToScVal(parseUsdc(amount), { type: "i128" })] as const;
const CALLS: Record<AttemptId, () => readonly [string, ...xdr.ScVal[]]> = {
  small: () => spend(g.payee, "0.05"),
  twice: () => spend(g.payee, "0.05", g.paid),
  stranger: () => spend(g.stranger, "0.05"),
  large: () => spend(g.payee, "5"),
  budget: () => spend(g.payee, "0.5"),
  release: () => ["accept", bytes(g.job)],
};

async function ask(id: AttemptId): Promise<AttemptAnswer> {
  try {
    const [method, ...args] = CALLS[id]();
    // As if the app's own backend had signed. Simulated only: never signed, never sent.
    const tx = new TransactionBuilder(new Account(g.operator, "0"), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(new Contract(g.contract).call(method, ...args)).setTimeout(30).build();
    const [{ passphrase }, sim] = await Promise.all([server.getNetwork(), server.simulateTransaction(tx)]);
    if (passphrase !== Networks.TESTNET) return { state: "unavailable" };
    if (rpc.Api.isSimulationRestore(sim)) return { state: "unavailable" };
    if (!rpc.Api.isSimulationError(sim)) return { state: "allowed", rule: null, ledger: sim.latestLedger };
    const rule = escrowError(sim.error);
    // Anything but one of the contract's own rules, such as a missing job after a testnet reset, is not a refusal.
    return rule && rule !== "JobNotFound" ? { state: "refused", rule, ledger: sim.latestLedger } : { state: "unavailable" };
  } catch {
    return { state: "unavailable" };
  }
}

/** The same question within a few seconds gets the same answer, so a busy page can't flood the network. */
export function attempt(id: AttemptId): Promise<AttemptAnswer> {
  const seen = recent.get(id);
  if (seen && Date.now() - seen.at < KEEP_MS) return seen.answer;
  const answer = ask(id);
  recent.set(id, { at: Date.now(), answer });
  return answer;
}
