"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { anotherCreated, confirmRecoveryEmail, renamePasskey, startAnother } from "@/app/actions/passkeys";
import { ActionForm, SubmitButton, TextField } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { Approve, approve } from "./approve";
import { explain, startRegistration, useSupport } from "./device";
import { SignatureLine, type Signing } from "./signature";
import { Unsupported, usable } from "./unsupported";

export interface KeyRow { id: string; name: string; synced: boolean; added: string; used: string }

export function PasskeyList({ keys }: { keys: KeyRow[] }) {
  return (
    <ul>
      {keys.map((k) => (
        <li key={k.id} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 border-b border-hair py-3 first:pt-0">
          <div>
            <p className="font-bold">{k.name}</p>
            <p className="label">Added {k.added}{k.used && `, last used ${k.used}`}. {k.synced ? "Backed up by your device's password manager." : "Only on this one device."}</p>
          </div>
          <div className="flex gap-3">
            <Dialog trigger={<Button variant="ghost" size="link" aria-label={`Rename ${k.name}`}>Rename</Button>} title="Rename this passkey" description="Pick something that tells you which device it's on.">
              <ActionForm action={renamePasskey} hidden={{ passkey: k.id }} className="grid gap-4"><TextField name="name" label="Name" defaultValue={k.name} maxLength={60} required /><SubmitButton className="justify-self-start">Save name</SubmitButton></ActionForm>
            </Dialog>
            {keys.length > 1 && <Approve ask={{ kind: "remove_passkey", passkey: k.id }} by="passkey" trigger={<Button variant="ghost" size="link" className="text-red" aria-label={`Remove ${k.name}`}>Remove</Button>}
              title={`Remove "${k.name}"?`} text="It will stop working here straight away, and any device signed in with it is signed out. Sign with one of your other passkeys to confirm." confirm="Remove this passkey" busyText="Removing it…" />}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Two signatures: the new passkey is made first, then one you already have lets it in. */
export function AddPasskey({ origin }: { origin: string }) {
  const support = useSupport(origin), router = useRouter();
  const [made, setMade] = useState<string | null>(null);
  const [line, setLine] = useState<Signing | null>(null);
  if (!usable(support)) return <Unsupported support={support} origin={origin} path="/app/settings" />;
  const problem = (text: string) => setLine({ state: "problem", text });

  async function create() {
    setLine({ state: "busy", text: "Waiting for your device…" });
    const s = await startAnother();
    if ("error" in s) return problem(s.error);
    let answer;
    try { answer = await startRegistration({ optionsJSON: s.options }); } catch (e) { return problem(explain(e)); }
    const r = await anotherCreated(s.id, answer);
    if ("error" in r) return problem(r.error);
    setMade(r.passkey);
    setLine({ state: "ready", text: "Made. Now sign with a passkey you already use." });
  }
  async function letIn() {
    setLine({ state: "busy", text: "Adding it to your account…" });
    const r = await approve({ kind: "add_passkey", passkey: made! });
    if ("error" in r) return problem(r.error);
    setMade(null);
    setLine({ state: "signed", text: r.message });
    router.refresh();
  }
  const busy = line?.state === "busy";
  return (
    <div className="grid justify-items-start gap-4">
      {line && <div className="w-full max-w-md"><SignatureLine {...line} /></div>}
      {made ? <Button onClick={letIn} disabled={busy}>Approve the new passkey</Button> : <Button variant="outline" onClick={create} disabled={busy}>Add another passkey</Button>}
    </div>
  );
}

export function RecoveryEmail({ current }: { current: string | null }) {
  const router = useRouter();
  const [email, setEmail] = useState(""), [code, setCode] = useState(""), [sent, setSent] = useState<string | null>(null);
  const [line, setLine] = useState<Signing | null>(null);
  const busy = line?.state === "busy";
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLine({ state: "busy", text: sent ? "Checking…" : "Waiting for your passkey…" });
    const r = sent ? await confirmRecoveryEmail(sent, code) : await approve({ kind: "recovery_email", email });
    if ("error" in r) return setLine({ state: "problem", text: r.error });
    if (sent) { setSent(null); setEmail(""); setCode(""); router.refresh(); } else setSent(r.code ?? null);
    setLine({ state: sent ? "signed" : "ready", text: r.message });
  }
  return (
    <form onSubmit={submit} className="grid max-w-md gap-4">
      {current && <p>We&apos;ll use <strong>{current}</strong>.</p>}
      {sent ? <Field id="email-code" label="Code from the email"><Input inputMode="numeric" autoComplete="one-time-code" className="num text-lg tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} required /></Field>
        : <Field id="recovery-email" label={current ? "Change it to" : "Recovery email"}><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>}
      {line && <SignatureLine {...line} />}
      <Button type="submit" variant={sent ? "default" : "outline"} className="justify-self-start" disabled={busy}>{sent ? "Confirm code" : "Send a code"}</Button>
    </form>
  );
}
