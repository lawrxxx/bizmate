"use client";
import { createContext, useActionState, useContext } from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "@/app/actions/shared";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Field, Input, Textarea } from "./ui/field";

const State = createContext<ActionState>({});

/** A form that runs a server action and shows what came back. */
export function ActionForm({ action, className, children, hidden, resultClassName }: {
  action: (s: ActionState, f: FormData) => Promise<ActionState>; className?: string; children: React.ReactNode;
  hidden?: Record<string, string>; resultClassName?: string;
}) {
  const [state, run] = useActionState(action, {});
  return (
    <State value={state}>
      {/* React clears a form after its action. Stopping that keeps what people typed if the server says no. */}
      <form action={run} className={className} onReset={(e) => e.preventDefault()}>
        {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        {children}
        <div aria-live="polite" className={cn("empty:hidden", resultClassName)}>
          {state.error && <p className="text-[0.9375rem] font-semibold text-red">{state.error}</p>}
          {state.message && <p className="text-[0.9375rem] font-semibold text-green">{state.message}</p>}
        </div>
      </form>
    </State>
  );
}

export function SubmitButton({ children, busy = "One moment…", ...props }: React.ComponentProps<typeof Button> & { busy?: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" {...props} disabled={pending || props.disabled} aria-busy={pending}>{pending ? busy : children}</Button>;
}

type Common = { name: string; label: string; hint?: string; optional?: boolean };
export function TextField({ name, label, hint, optional, ...rest }: Common & React.ComponentProps<"input">) {
  const { fields } = useContext(State);
  return <Field id={name} label={label} hint={hint} optional={optional} error={fields?.[name]}><Input name={name} {...rest} /></Field>;
}
export function AreaField({ name, label, hint, optional, ...rest }: Common & React.ComponentProps<"textarea">) {
  const { fields } = useContext(State);
  return <Field id={name} label={label} hint={hint} optional={optional} error={fields?.[name]}><Textarea name={name} {...rest} /></Field>;
}
