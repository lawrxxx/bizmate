/** Money is held as whole USDC units with 7 decimals, never as a float. */
export const UNITS_PER_USDC = 10_000_000n;

export function parseUsdc(input: string): bigint {
  const m = /^(\d{1,9})(?:\.(\d{1,7}))?$/.exec(input.trim());
  if (!m) throw new Error("Enter an amount like 12.50");
  return BigInt(m[1]!) * UNITS_PER_USDC + BigInt((m[2] ?? "").padEnd(7, "0"));
}

export function toDecimalString(units: bigint): string {
  const neg = units < 0n;
  const abs = neg ? -units : units;
  const frac = (abs % UNITS_PER_USDC).toString().padStart(7, "0");
  return `${neg ? "-" : ""}${abs / UNITS_PER_USDC}.${frac}`;
}

/**
 * For display: 1,234.50 test USDC. Never a dollar sign, because nothing here is
 * real money. Shows extra decimals only when they matter.
 */
export function formatMoney(units: bigint | number): string {
  const u = BigInt(units);
  const abs = u < 0n ? -u : u;
  let frac = (abs % UNITS_PER_USDC).toString().padStart(7, "0").replace(/0+$/, "");
  frac = frac.padEnd(2, "0");
  return `${u < 0n ? "−" : ""}${(abs / UNITS_PER_USDC).toLocaleString("en-US")}.${frac} test USDC`;
}
