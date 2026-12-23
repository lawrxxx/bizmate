"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { signInWithPasskey, startSignIn } from "@/app/actions/passkeys";
import { Button } from "@/components/ui/button";
import { assert, explain, useSupport } from "./device";
import { SignatureLine, type Signing } from "./signature";
import { Unsupported, usable } from "./unsupported";

const READY: Signing = { state: "ready", text: "Sign with your face, fingerprint or screen lock" };

export function PasskeySignIn({ origin, email }: { origin: string; email: boolean }) {
  const support = useSupport(origin), router = useRouter();
  const [line, setLine] = useState(READY);
  if (!usable(support)) return <Unsupported support={support} origin={origin} path="/login" email={email} />;

  async function go() {
    setLine({ state: "busy", text: "Waiting for your device…" });
    const s = await startSignIn();
    if ("error" in s || s.step !== "check") return setLine({ state: "problem", text: "error" in s ? s.error : "Please try again." });
    let answer;
    try { answer = await assert(s.options); } catch (e) { return setLine({ state: "problem", text: explain(e) }); }
    setLine({ state: "busy", text: "Checking…" });
    const r = await signInWithPasskey(s.id, answer);
    if ("error" in r) return setLine({ state: "problem", text: r.error });
    setLine({ state: "signed", text: "Signed in" });
    router.replace("/app");
    router.refresh();
  }
  const busy = line.state === "busy" || line.state === "signed";
  return (
    <div className="grid gap-6">
      <SignatureLine {...line} />
      <Button size="lg" onClick={go} disabled={busy} aria-busy={busy}>Sign in with a passkey</Button>
    </div>
  );
}
