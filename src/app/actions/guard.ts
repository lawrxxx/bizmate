"use server";
import { ATTEMPTS, type AttemptAnswer } from "@/lib/guard-job";
import { attempt } from "@/server/stellar/guard";

/** Open to everyone. It only picks one of the fixed questions and reads public testnet. */
export async function tryAttempt(id: string): Promise<AttemptAnswer> {
  const known = ATTEMPTS.find((a) => a.id === id);
  return known ? attempt(known.id) : { state: "unavailable" };
}
