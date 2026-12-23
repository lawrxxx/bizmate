import "server-only";
import { Asset, Keypair, Networks, rpc } from "@stellar/stellar-sdk";
import { passkeyEnv, stellarEnv } from "../env";

/**
 * This build only ever signs for testnet. The passphrase is part of what gets
 * signed, so nothing produced here is valid on the public network.
 */
export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const X402_NETWORK = "stellar:testnet" as const;

let server: rpc.Server | undefined;
export function rpcServer() {
  const url = stellarEnv.read().STELLAR_RPC_URL;
  return (server ??= new rpc.Server(url, { allowHttp: url.startsWith("http://localhost") }));
}

/** Refuses to run if the configured endpoint is some other network. */
let checked: Promise<void> | undefined;
export function assertTestnet() {
  return (checked ??= rpcServer().getNetwork().then((n) => {
    if (n.passphrase !== NETWORK_PASSPHRASE) throw new Error("STELLAR_RPC_URL is not a testnet endpoint");
  }).catch((e: unknown) => { checked = undefined; throw e; }));
}

export const usdc = () => new Asset("USDC", stellarEnv.read().USDC_ISSUER);
export const usdcContract = () => usdc().contractId(NETWORK_PASSPHRASE);

export const operator = () => Keypair.fromSecret(stellarEnv.read().OPERATOR_SECRET_KEY);
export const arbiter = () => Keypair.fromSecret(stellarEnv.read().ARBITER_SECRET_KEY);
export const spender = () => Keypair.fromSecret(stellarEnv.read().SPENDER_SECRET_KEY);
export const sponsor = () => Keypair.fromSecret(passkeyEnv.read().SPONSOR_SECRET_KEY);
export const guardian = () => Keypair.fromSecret(passkeyEnv.read().RECOVERY_SECRET_KEY);
export function testFloat() {
  const s = stellarEnv.read().TEST_FLOAT_SECRET_KEY;
  return s ? Keypair.fromSecret(s) : null;
}

export const explorerTx = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
