"use client";
import { useState, useTransition } from "react";
import { tryAttempt } from "@/app/actions/guard";
import { ATTEMPTS, type AttemptAnswer, type AttemptId } from "@/lib/guard-job";
import { cn } from "@/lib/utils";

/** Lets a visitor ask the real contract for something and see what it says. */
export function GuardCheck() {
  const [picked, setPicked] = useState<AttemptId | null>(null);
  const [answer, setAnswer] = useState<AttemptAnswer | null>(null);
  const [busy, start] = useTransition();
  const chosen = ATTEMPTS.find((a) => a.id === picked);
  const ask = (id: AttemptId) => {
    setPicked(id);
    setAnswer(null);
    start(async () => setAnswer(await tryAttempt(id).catch(() => ({ state: "unavailable" as const }))));
  };
  return (
    <div className="grid md:grid-cols-[1fr_1fr]">
      <ul className="border-b border-rule md:border-r md:border-b-0">
        {ATTEMPTS.map((a) => (
          <li key={a.id} className="border-b border-hair last:border-0">
            <button type="button" disabled={busy} aria-pressed={picked === a.id} onClick={() => ask(a.id)}
              className={cn("min-h-12 w-full px-5 py-3 text-left font-semibold text-pen hover:bg-pen-wash", picked === a.id && "bg-pen-wash")}>{a.ask}</button>
          </li>
        ))}
      </ul>
      <div className="min-h-52 p-5" role="status">
        {!chosen ? <p className="text-pencil">Pick something to try. The contract answers live from testnet.</p>
          : !answer ? <p className="text-pencil">Asking the contract…</p>
          : answer.state === "unavailable" ? <p>The test network didn&apos;t give an answer just now. Try again in a moment.</p>
          : (
            <>
              <p className={cn("text-3xl font-bold", answer.state === "refused" ? "text-red" : "text-green")}>{answer.state === "refused" ? "Refused" : "Allowed"}</p>
              <p className="mt-3">{chosen.why}</p>
              <p className="label num mt-4">{answer.rule && <>Contract error: {answer.rule}. </>}Checked at ledger {answer.ledger.toLocaleString("en-US")}. Nothing was sent.</p>
            </>
          )}
      </div>
    </div>
  );
}
