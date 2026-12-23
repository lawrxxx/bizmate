import "server-only";
import { Config } from "@stellar/stellar-sdk";
import { x402Client } from "@x402/core/client";
import { x402HTTPClient } from "@x402/core/http";
import type { PaymentRequirements } from "@x402/core/types";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { stellarEnv } from "../env";
import { X402_NETWORK, assertTestnet, spender, usdcContract } from "../stellar/config";

export interface Quote { amount: bigint; payTo: string; network: string; asset: string; raw: PaymentRequirements; paymentRequired: unknown }

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
    redirect: "error", signal: AbortSignal.timeout(60_000),
  });

function client(approved?: Quote) {
  const e = stellarEnv.read();
  // The payment library has no setting of its own for a local test network.
  if (e.STELLAR_RPC_URL.startsWith("http://localhost")) Config.setAllowHttp(true);
  const scheme = new ExactStellarScheme(createEd25519Signer(spender().secret(), X402_NETWORK), {
    url: e.STELLAR_RPC_URL, horizonUrl: e.STELLAR_HORIZON_URL,
  });
  // Even inside the payment library, only the exact price the finance rules
  // approved can be signed.
  const c = new x402Client((_v, accepts) => {
    const match = accepts.find((a) => approved && a.scheme === "exact" && a.network === approved.network &&
      a.asset === approved.asset && a.payTo === approved.payTo && BigInt(a.amount) === approved.amount);
    if (!match) throw new Error("The price or payee changed after approval");
    return match;
  }).register(X402_NETWORK, scheme);
  if (approved) {
    c.setSpendControls({
      maxAmountPerPayment: false, // replaced by the exact cap on the next line
      allowedAssets: [{ network: X402_NETWORK, asset: usdcContract(), maxAmountPerPayment: approved.amount.toString() }],
    });
  }
  return new x402HTTPClient(c);
}

/** Asks for the price without paying. */
export async function getQuote(url: string, body: unknown): Promise<Quote> {
  const res = await post(url, body);
  if (res.status !== 402) throw new Error(`Expected a price, the service answered ${res.status}`);
  const pr = client().getPaymentRequiredResponse((n) => res.headers.get(n), await res.json().catch(() => ({})));
  const raw = pr.accepts.find((a) => a.scheme === "exact" && a.network === X402_NETWORK && a.asset === usdcContract());
  if (!raw) throw new Error("The service does not take test USDC on Stellar");
  return { amount: BigInt(raw.amount), payTo: raw.payTo, network: raw.network, asset: raw.asset, raw, paymentRequired: pr };
}

/**
 * Pays an approved quote and returns the answer. `txHash` is what the service
 * claims. The caller must look it up on the network before believing it.
 */
export async function payQuote(url: string, body: unknown, quote: Quote): Promise<{ data: unknown; txHash: string }> {
  await assertTestnet();
  const http = client(quote);
  const payload = await http.createPaymentPayload(quote.paymentRequired as Parameters<typeof http.createPaymentPayload>[0]);
  const res = await post(url, body, http.encodePaymentSignatureHeader(payload));
  const settled = http.getPaymentSettleResponse((n) => res.headers.get(n));
  if (!res.ok || !settled?.success) throw new Error(`The service did not complete the payment (${res.status})`);
  return { data: await res.json(), txHash: settled.transaction };
}
