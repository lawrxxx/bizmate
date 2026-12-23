import * as React from "react";
import { cn } from "@/lib/utils";

const control = "w-full rounded-sheet border border-ink/45 bg-paper px-3 text-base text-ink placeholder:text-pencil/80 aria-invalid:border-red aria-invalid:border-2";

function Input({ className, ...props }: React.ComponentProps<"input">) {
  return <input data-slot="input" className={cn(control, "h-11", className)} {...props} />;
}
function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea data-slot="textarea" className={cn(control, "min-h-28 py-2.5 leading-relaxed", className)} {...props} />;
}

/** A label, its control, a hint and an error, wired together for screen readers. */
function Field({ id, label, hint, error, optional, children }: {
  id: string; label: string; hint?: string; error?: string; optional?: boolean;
  children: React.ReactElement<{ id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean }>;
}) {
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-semibold">{label}{optional && <span className="font-normal text-pencil"> (optional)</span>}</label>
      {hint && <p id={`${id}-hint`} className="-mt-1 text-sm text-pencil">{hint}</p>}
      {React.cloneElement(children, { id, "aria-describedby": described, "aria-invalid": error ? true : undefined })}
      {error && <p id={`${id}-error`} className="text-sm font-semibold text-red">{error}</p>}
    </div>
  );
}
export { Field, Input, Textarea };
