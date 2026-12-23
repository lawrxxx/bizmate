"use client";
import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { beginApproval, finishApproval } from "@/app/actions/passkeys";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/field";
import type { Ask } from "@/server/passkeys/approvals";
import { assert, explain } from "./device";
import { SignatureLine, type Signing } from "./signature";

/** Runs one approval from start to finish. Throws nothing: problems come back as words. */
export async function approve(ask: Ask, password?: string): Promise<{ message: string; code?: string } | { error: string }> {
  const b = await beginApproval(ask);
  if ("error" in b) return b;
  if (!b.options) return finishApproval(b.id, { password: password ?? "" });
  let passkey;
  try { passkey = await assert(b.options); } catch (e) { return { error: explain(e) }; }
  return finishApproval(b.id, { passkey });
}

/** Something to fill in before signing. It becomes part of what is approved. */
export interface Blank { name: string; label: string; hint?: string; short?: boolean }

/**
 * One action, written out in full, with a line to sign. What it says here is
 * what the signature covers.
 */
export function Approve({ ask, by, trigger, title, text, rows = [], confirm, busyText = "One moment…", blanks = [] }: {
  ask: Ask; by: "passkey" | "password"; trigger: React.ReactNode; title: string; text: string;
  rows?: [string, string][]; confirm: string; busyText?: string; blanks?: Blank[];
}) {
  return (
    <Dialog trigger={trigger} title={title} description={text}>
      <Slip {...{ ask, by, rows, confirm, busyText, blanks }} />
    </Dialog>
  );
}

function Slip({ ask, by, rows, confirm, busyText, blanks }: {
  ask: Ask; by: "passkey" | "password"; rows: [string, string][]; confirm: string; busyText: string; blanks: Blank[];
}) {
  const router = useRouter(), id = useId();
  const [line, setLine] = useState<Signing>({ state: "ready", text: by === "passkey" ? "Sign with your passkey" : "Confirm with your password" });
  const [password, setPassword] = useState(""), [filled, setFilled] = useState<Record<string, string>>({});
  const busy = line.state === "busy" || line.state === "signed";
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLine({ state: "busy", text: busyText });
    const r = await approve({ ...ask, ...filled } as Ask, password);
    setPassword("");
    if ("error" in r) return setLine({ state: "problem", text: r.error });
    setLine({ state: "signed", text: r.message });
    router.refresh();
  }
  return (
    <form onSubmit={submit} className="grid gap-5">
      {rows.length > 0 && (
        <dl className="border-y border-rule">
          {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-6 border-b border-hair py-2.5 last:border-0"><dt className="text-pencil">{k}</dt><dd className="num text-right font-semibold">{v}</dd></div>)}
        </dl>
      )}
      {blanks.map((b) => {
        const props = { value: filled[b.name] ?? "", required: true, onChange: (e: { target: { value: string } }) => setFilled((f) => ({ ...f, [b.name]: e.target.value })) };
        return <Field key={b.name} id={`${id}${b.name}`} label={b.label} hint={b.hint}>{b.short ? <Input inputMode="decimal" {...props} /> : <Textarea minLength={10} maxLength={3000} {...props} />}</Field>;
      })}
      {by === "password" && <Field id={`${id}p`} label="Your password"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>}
      <SignatureLine {...line} />
      <Button type="submit" size="lg" disabled={busy} aria-busy={busy}>{confirm}</Button>
    </form>
  );
}
