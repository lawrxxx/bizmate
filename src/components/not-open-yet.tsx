import Link from "next/link";

/** Shown when this copy of the app has no working way to sign in yet. */
export function NotOpenYet() {
  return <p role="status" className="sheet sheet-yellow mt-6 p-4">Sign-in isn&apos;t switched on for this copy of the prototype yet. Until it is, you can <Link className="link text-ink" href="/demo">see how the demo works and check a recorded run on testnet</Link>.</p>;
}
