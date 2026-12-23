import { timingSafeEqual, createHash } from "node:crypto";
import { after } from "next/server";
import { appEnv } from "@/server/env";
import { continueWork, workerTurn } from "@/server/worker";

export const maxDuration = 300;

const same = (a: string, b: string) => {
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(a), h(b));
};

/** Vercel Cron calls this with GET, the app calls itself with POST. Both send the secret. */
async function handle(req: Request) {
  if (!same(req.headers.get("authorization") ?? "", `Bearer ${appEnv.read().CRON_SECRET}`)) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }
  after(async () => {
    try { await workerTurn(); } catch (e) { console.error("worker turn failed", e); }
    await continueWork();
  });
  return Response.json({ ok: true }, { status: 202 });
}
export { handle as GET, handle as POST };
