import Link from "next/link";
import { Logo } from "@/components/brand";
export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl px-5 py-10"><Logo />
      <h1 className="mt-14 text-4xl">We can&apos;t find that page</h1>
      <p className="mt-3 text-pencil">The address may be wrong, or it belongs to a different account.</p>
      <p className="mt-6"><Link className="link" href="/app">Go to your jobs</Link></p>
    </main>
  );
}
