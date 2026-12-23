"use client";
import Link from "next/link";
import { useState } from "react";
import { recoverWithCode, startRecovery } from "@/app/actions/passkeys";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { formatTime } from "@/lib/utils";
import type { Step } from "@/server/passkeys/flows";
import { type Outcome, check, make, useSupport } from "./device";
import { SignatureLine, type Signing } from "./signature";
import { Unsupported, usable } from "./unsupported";

type Create = Extract<Step, { step: "create" }>;
type At = { at: "email" } | { at: "code"; id: string } | { at: "passkey"; create: Create } | { at: "wait"; readyAt: string } | { at: "password" };

export function Recover({ origin }: { origin: string }) {
  const support = useSupport(origin);
  const [at, setAt] = useState<At>({ at: "email" });
  const [email, setEmail] = useState(""), [code, setCode] = useState("");
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [again, setAgain] = useState<Extract<Outcome, { again: unknown }>["again"] | null>(null);
  if (!usable(support)) return <Unsupported support={support} origin={origin} path="/recover" />;

  const doing = (fn: () => Promise<string | void>) => async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError("");
    setError((await fn()) || "");
    setBusy(false);
  };
  const problem = error && <p role="alert" className="font-semibold text-red">{error}</p>;

  if (at.at === "email") return (
    <form className="grid gap-5" onSubmit={doing(async () => {
      const r = await startRecovery(email);
      if ("error" in r) return r.error;
      setAt({ at: "code", id: r.id });
    })}>
      <Field id="recover-email" label="Your recovery email"><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
      {problem}<Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send me a code"}</Button>
    </form>
  );
  if (at.at === "code") return (
    <form className="grid gap-5" onSubmit={doing(async () => {
      const r = await recoverWithCode(at.id, code);
      if ("error" in r) return r.error;
      if (r.step === "create") setAt({ at: "passkey", create: r });
      else if (r.step === "waiting") setAt({ at: "wait", readyAt: r.readyAt });
      else if (r.step === "password") setAt({ at: "password" });
    })}>
      <p>If {email} is the recovery email for an account, a 6-digit code is on its way.</p>
      <Field id="recover-code" label="Code from the email"><Input inputMode="numeric" autoComplete="one-time-code" pattern="\s*\d{6}\s*" className="num text-lg tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} required /></Field>
      {problem}<Button type="submit" disabled={busy}>{busy ? "Checking…" : "Continue"}</Button>
      <Button variant="ghost" size="link" className="justify-self-start" onClick={() => { setCode(""); setError(""); setAt({ at: "email" }); }}>Use a different email</Button>
    </form>
  );
  if (at.at === "passkey") {
    const settle = (r: Outcome): string | void => {
      setAgain("again" in r ? r.again : null);
      if ("error" in r) { setAt({ at: "email" }); return `${r.error} You'll need a new code.`; }
      if ("done" in r && r.done.readyAt) setAt({ at: "wait", readyAt: r.done.readyAt });
    };
    const line: Signing = busy ? { state: "busy", text: "Waiting for your device…" } : { state: "ready", text: again ? "Saved. Sign once with it to finish." : "Your new passkey signs here" };
    return (
      <form className="grid gap-6" onSubmit={doing(async () => settle(again ? await check(again) : await make(at.create)))}>
        <p>That&apos;s your email confirmed. Now make a new passkey on this device.</p>
        <SignatureLine {...line} />{problem}
        <Button type="submit" size="lg" disabled={busy}>{again ? "Sign once to finish" : "Make a new passkey"}</Button>
      </form>
    );
  }
  if (at.at === "password") return <p>This account signs in with an email and password, not a passkey. <Link className="link" href="/forgot">Reset your password</Link> instead.</p>;
  return (
    <div className="grid gap-4">
      <SignatureLine state="signed" text="Your new passkey is saved" />
      <p>You can sign in with it from <strong className="num">{formatTime(at.readyAt)} UTC</strong>.</p>
      <p className="text-pencil">We wait so that if someone else got into your email, you have time to stop them. If you find your old passkey before then, just sign in with it and the recovery is cancelled.</p>
    </div>
  );
}
