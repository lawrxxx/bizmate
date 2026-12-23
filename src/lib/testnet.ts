/**
 * BizMate is a testnet prototype. These are the checks that keep it there, and
 * the only place explorer links are made.
 */
export const NETWORK_NAME = "Stellar testnet";
/** Circle's USDC on the public network, which has real value. Refused as a setting. */
const REAL_USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const LOCAL = ["localhost", "127.0.0.1"];

/** True for Stellar testnet servers and a test network on this machine. Anything else is refused, not guessed at. */
export function isTestnetUrl(value: string): boolean {
  let u: URL;
  try { u = new URL(value); } catch { return false; }
  if (LOCAL.includes(u.hostname)) return true;
  if (u.protocol !== "https:") return false;
  return u.hostname === "friendbot.stellar.org" || /(^|[.-])testnet([.-]|$)/.test(u.hostname);
}
export const isTestIssuer = (address: string) => address !== REAL_USDC_ISSUER;

const EXPLORER = "https://stellar.expert/explorer/testnet";
export const explorerTx = (hash: string) => `${EXPLORER}/tx/${hash}`;
/** Contracts and smart accounts start with C, ordinary accounts with G. */
export const explorerAddress = (a: string) => `${EXPLORER}/${a.startsWith("C") ? "contract" : "account"}/${a}`;
export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-6)}`;
