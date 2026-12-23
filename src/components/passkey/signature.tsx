import { cn } from "@/lib/utils";

export type Signing = { state: "ready" | "busy" | "signed" | "problem"; text: string };

/** The line at the bottom of a form where you'd put your name. A passkey signs it. */
export function SignatureLine({ state, text }: Signing) {
  return (
    <div className="flex items-end gap-3 border-b-2 border-ink pb-2" aria-live="polite">
      <span aria-hidden="true" className="text-2xl leading-none font-bold text-pen">{"\u00d7"}</span>
      <p className={cn("min-h-6 flex-1", state === "problem" ? "font-semibold text-red" : state === "signed" ? "font-semibold text-ink" : "text-pencil")}>{text}</p>
      <svg viewBox="0 0 60 28" aria-hidden="true" className={cn("signed h-7 w-15 shrink-0 fill-none stroke-pen stroke-[2.5]", state === "signed" && "is-signed")}>
        <path pathLength="1" strokeLinecap="round" strokeLinejoin="round" d="M4 20c5-14 11-18 12-13s-9 17-5 17 9-12 13-12-3 10 1 10 6-9 9-9 0 8 4 8 9-6 18-9" />
      </svg>
    </div>
  );
}
