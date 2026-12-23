"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { startLink, startSignUp } from "@/app/actions/passkeys";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { type Outcome, check, make, useSupport } from "./device";
import { SignatureLine, type Signing } from "./signature";
import { Unsupported, usable } from "./unsupported";

/** Makes someone's first passkey: for a new account, or for one that has used email until now. */
export function FirstPasskey({ origin, mode, email }: { origin: string; mode: "signup" | "link"; email?: boolean }) {
  const support = useSupport(origin), router = useRouter(), linking = mode === "link";
  const [line, setLine] = useState<Signing>({ state: "ready", text: linking ? "Sign with your new passkey" : "Your passkey signs here" });
  const [again, setAgain] = useState<Extract<Outcome, { again: unknown }>["again"] | null>(null);
  const [value, setValue] = useState("");
  if (!usable(support)) return <Unsupported support={support} origin={origin} path={linking ? "/app/settings" : "/signup"} email={email} />;

  function settle(r: Outcome) {
    setAgain("again" in r ? r.again : null);
    if ("error" in r) return setLine({ state: "problem", text: r.error });
    if ("again" in r) return setLine({ state: "ready", text: "Your passkey is saved. Sign once with it to finish." });
    setLine({ state: "signed", text: r.done.message ?? "That's you" });
    if (r.done.next) router.replace(r.done.next);
    router.refresh();
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLine({ state: "busy", text: "Waiting for your device…" });
    if (again) return settle(await check(again, linking));
    const s = await (linking ? startLink(value) : startSignUp(value));
    if ("error" in s) return settle(s);
    if (s.step === "create") settle(await make(s, linking));
  }
  const busy = line.state === "busy" || line.state === "signed";
  return (
    <form onSubmit={submit} className="grid gap-6">
      {linking
        ? <Field id="link-password" label="Your current password" hint="So we know it's really you"><Input type="password" autoComplete="current-password" value={value} onChange={(e) => setValue(e.target.value)} required /></Field>
        : <Field id="passkey-name" label="Your name"><Input autoComplete="name" value={value} onChange={(e) => setValue(e.target.value)} required maxLength={120} /></Field>}
      <SignatureLine {...line} />
      <Button type="submit" size={linking ? "default" : "lg"} disabled={busy} aria-busy={busy} className={linking ? "justify-self-start" : ""}>
        {again ? "Sign once to finish" : linking ? "Set up a passkey" : "Create account"}
      </Button>
    </form>
  );
}
