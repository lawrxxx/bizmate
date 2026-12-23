"use client";
import { Button } from "@/components/ui/button";
export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="sheet max-w-xl p-8">
      <h1 className="text-2xl">This page didn&apos;t load</h1>
      <p className="mt-2 mb-5 text-pencil">Something went wrong on our side. Your jobs and test USDC are not affected.</p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
