"use client";
import type { Support } from "./device";

export const usable = (s: Support) => s === "yes" || s === "checking";

/** Why passkeys can't be used here, and what to do about it. */
export function Unsupported({ support, origin, path, email }: { support: Support; origin: string; path: string; email?: boolean }) {
  if (usable(support)) return null;
  return (
    <p role="status" className="sheet sheet-yellow p-4">
      {support === "in-app" ? "You're inside another app's browser, which can't use passkeys. Open this page in Safari or Chrome to carry on."
        : support === "wrong-address" ? <>Passkeys only work on our main address. <a className="link text-ink" href={`${origin}${path}`}>Go there now</a>.</>
        : `This browser can't use passkeys. ${email ? "Update it, try another one, or use your email below." : "Update it, or try another one."}`}
    </p>
  );
}
