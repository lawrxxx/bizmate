import { PageCheckRequest, checkPage } from "@/server/finance/page-check";
import { charge } from "@/server/finance/x402-seller";
import { x402Env } from "@/server/env";

export const maxDuration = 60;

/**
 * A small working x402 service: send a page, pay the quoted price in test USDC,
 * get a report. It is here so the purchase flow can be used end to end on
 * testnet. It is off unless its own address is set, and it is a separate
 * seller with its own account, not part of BizMate's treasury.
 */
export async function POST(req: Request) {
  if (!x402Env.ready()) return Response.json({ error: "Not available" }, { status: 404 });
  if (Number(req.headers.get("content-length") ?? 0) > 700_000) return Response.json({ error: "Too large" }, { status: 413 });
  const body = PageCheckRequest.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send { html, css }" }, { status: 400 });
  return charge(req, "Independent check of one web page", () => checkPage(body.data.html, body.data.css));
}
