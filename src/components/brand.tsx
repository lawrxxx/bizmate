import Link from "next/link";
import { cn } from "@/lib/utils";

/** Three sheets of a work order, top one signed with a B. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8", className)} aria-hidden="true">
      <rect x="9.5" y="8.5" width="20" height="22" fill="#f9d3d8" stroke="#171a26" />
      <rect x="6" y="5" width="20" height="22" fill="#ffe98a" stroke="#171a26" />
      <rect x="2.5" y="1.5" width="20" height="22" fill="#fff" stroke="#171a26" />
      <path fill="#2340c0" d="M7.6 6h5.7c2.6 0 4.1 1.2 4.1 3.2 0 1.4-.8 2.4-2.1 2.8 1.7.3 2.7 1.4 2.7 3.1 0 2.3-1.7 3.7-4.5 3.7H7.6V6Zm3 2.4v2.8h2.1c1.1 0 1.7-.5 1.7-1.4s-.6-1.4-1.7-1.4h-2.1Zm0 4.9v3.1h2.5c1.2 0 1.8-.6 1.8-1.6s-.7-1.5-1.9-1.5h-2.4Z" />
    </svg>
  );
}
export function Logo({ href = "/", invert }: { href?: string; invert?: boolean }) {
  return (
    <Link href={href} className={cn("inline-flex min-h-11 items-center gap-2.5 text-xl font-bold tracking-tight [font-stretch:112%]", invert && "text-white")}>
      <Mark />BizMate
    </Link>
  );
}
export function TestStrip() {
  return (
    <p className="bg-ink px-4 py-2 text-center text-sm text-white">
      Prototype on Stellar testnet. Payments use test USDC, which has no real value. <Link href="/demo" className="whitespace-nowrap underline underline-offset-3 hover:decoration-2">How the demo works</Link>
    </p>
  );
}
export function BuiltOnStellar({ className }: { className?: string }) {
  return (
    <p className={cn("text-pencil", className)}>
      Built on <a className="link" href="https://stellar.org" target="_blank" rel="noopener noreferrer">Stellar</a>
    </p>
  );
}
