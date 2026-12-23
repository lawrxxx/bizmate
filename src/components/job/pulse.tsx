"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/** Refreshes the page when something on the job has really changed. */
export function Pulse({ jobId, active }: { jobId: string; active: boolean }) {
  const router = useRouter();
  const seen = useRef<string | null>(null);
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (!document.hidden) {
        try {
          const r = await fetch(`/api/jobs/${jobId}/pulse`, { cache: "no-store" });
          if (r.ok) {
            const { version } = (await r.json()) as { version: string };
            if (seen.current !== null && seen.current !== version) router.refresh();
            seen.current = version;
          }
        } catch { /* offline for a moment, try again */ }
      }
      if (!stop) timer = setTimeout(tick, active ? 3000 : 20_000);
    };
    void tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [jobId, active, router]);
  return null;
}
