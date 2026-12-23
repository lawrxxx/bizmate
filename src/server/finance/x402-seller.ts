import "server-only";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import { HTTPFacilitatorClient } from "@x402/core/server";
import type { PaymentPayload, PaymentRequired, PaymentRequirements, SettleResponse, VerifyResponse } from "@x402/core/types";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/facilitator";
import { parseUsdc } from "@/lib/money";
import { stellarEnv, x402Env } from "../env";
import { X402_NETWORK, assertTestnet, usdcContract } from "../stellar/config";

interface Facilitator {
  verify(p: PaymentPayload, r: PaymentRequirements): Promise<VerifyResponse>;
  settle(p: PaymentPayload, r: PaymentRequirements): Promise<SettleResponse>;
}
/** A hosted facilitator if one is set, otherwise our own with a separate fee-paying account. */
function facilitator(): Facilitator {
  const e = x402Env.read();
  if (e.X402_FACILITATOR_URL) return new HTTPFacilitatorClient({ url: e.X402_FACILITATOR_URL });
  if (!e.X402_FACILITATOR_SECRET_KEY) throw new Error("Set X402_FACILITATOR_URL or X402_FACILITATOR_SECRET_KEY");
  const s = stellarEnv.read();
  return new ExactStellarScheme([createEd25519Signer(e.X402_FACILITATOR_SECRET_KEY, X402_NETWORK)], {
    rpcConfig: { url: s.STELLAR_RPC_URL, horizonUrl: s.STELLAR_HORIZON_URL }, maxTransactionFeeStroops: 5_000_000,
    // The library bids the minimum, and a busy network leaves those waiting until they expire.
    inclusionFeeStroops: 200_000,
  });
}

export async function charge(req: Request, description: string, work: () => unknown): Promise<Response> {
  const e = x402Env.read();
  const price: PaymentRequirements = {
    scheme: "exact", network: X402_NETWORK, asset: usdcContract(), amount: parseUsdc(e.X402_PAGE_CHECK_PRICE).toString(),
    payTo: e.X402_SELLER_ADDRESS, maxTimeoutSeconds: 60, extra: { areFeesSponsored: true },
  };
  const required = (error: string) => {
    const pr: PaymentRequired = {
      x402Version: 2, error, accepts: [price],
      resource: { url: req.url, description, mimeType: "application/json" },
    };
    return Response.json(pr, { status: 402, headers: { "PAYMENT-REQUIRED": encodePaymentRequiredHeader(pr) } });
  };
  const header = req.headers.get("payment-signature");
  if (!header) return required("Payment required");
  let payload: PaymentPayload;
  try { payload = decodePaymentSignatureHeader(header); } catch { return required("Unreadable payment"); }
  await assertTestnet();
  const f = facilitator();
  const check = await f.verify(payload, price);
  if (!check.isValid) return required(check.invalidReason ?? "Payment not valid");
  // Do the work before taking the money, so a failure here costs the buyer nothing.
  const result = work();
  const settled = await f.settle(payload, price);
  if (!settled.success) return required(settled.errorReason ?? "Payment did not settle");
  return Response.json(result, { headers: { "PAYMENT-RESPONSE": encodePaymentResponseHeader(settled) } });
}
