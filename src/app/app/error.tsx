"use client";
import { useRouter } from "next/navigation";
import { startTransition, useCallback, useEffect } from "react";
import { Button } from "@/components/ui/button";

/** When a page last recovered by itself, so one that is really broken doesn't loop. */
let lastTry = 0;

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  // Clearing the error alone would show the same broken result again. The page has to be fetched anew.
  const again = useCallback(() => startTransition(() => { router.refresh(); reset(); }), [router, reset]);
  useEffect(() => {
    console.error("page failed", error.digest ?? "", error);
    if (Date.now() - lastTry < 30_000) return;
    lastTry = Date.now();
    const t = setTimeout(again, 800);
    return () => clearTimeout(t);
  }, [error, again]);
  return (
    <div className="sheet max-w-xl p-8">
      <h1 className="text-2xl">This page didn&apos;t load</h1>
      <p className="mt-2 mb-5 text-pencil">Something went wrong on our side. Your jobs and test USDC are not affected.</p>
      <Button onClick={again}>Try again</Button>
    </div>
  );
}
