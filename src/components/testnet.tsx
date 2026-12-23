import { explorerAddress, shortAddress } from "@/lib/testnet";
import { cn } from "@/lib/utils";

/** Stamped next to anything that touches the blockchain. */
export function TestnetLabel({ className }: { className?: string }) {
  return <span className={cn("inline-flex items-center rounded-sheet border border-ink/60 bg-paper px-1.5 py-0.5 text-[0.8125rem] leading-tight font-semibold whitespace-nowrap text-ink", className)}>Stellar testnet</span>;
}
/** An account or contract, linked to the testnet explorer. */
export function Address({ of, className }: { of: string; className?: string }) {
  return <a className={cn("link num", className)} href={explorerAddress(of)} title={of} target="_blank" rel="noopener noreferrer">{shortAddress(of)}</a>;
}
/** A large amount, with the unit kept small beside it. */
export function Amount({ value }: { value: string }) {
  const [n, ...unit] = value.split(" ");
  return <>{n} <span className="text-base font-semibold text-pencil">{unit.join(" ")}</span></>;
}
