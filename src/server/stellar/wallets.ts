import "server-only";
import { Account, BASE_FEE, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { maybe, must, serviceDb } from "../db";
import { stellarEnv } from "../env";
import { NETWORK_PASSPHRASE, assertTestnet, rpcServer, usdc } from "./config";
import { decryptSecret, encryptSecret } from "./crypto";

export interface Wallet { business_id: string; address: string; ready: boolean }

/** Creates the business's balance account once, however many times it is called. */
export async function ensureWallet(businessId: string): Promise<Wallet> {
  const db = serviceDb();
  const find = async () =>
    (await maybe(db.from("wallets").select("*").eq("business_id", businessId).maybeSingle())) as Wallet | null;
  let wallet = await find();
  if (!wallet) {
    const kp = Keypair.random();
    // The key row goes first: a wallet without a stored key must never exist.
    await maybe(db.from("wallet_keys").upsert({
      business_id: businessId,
      ciphertext: encryptSecret(kp.secret(), stellarEnv.read().WALLET_ENCRYPTION_KEY, businessId),
    }, { onConflict: "business_id", ignoreDuplicates: true }));
    const stored = await customerKeypair(businessId);
    await maybe(db.from("wallets").upsert(
      { business_id: businessId, address: stored.publicKey() }, { onConflict: "business_id", ignoreDuplicates: true },
    ));
    wallet = (await find())!;
  }
  if (!wallet.ready) {
    await activate(await customerKeypair(businessId));
    await maybe(db.from("wallets").update({ ready: true }).eq("business_id", businessId));
    wallet = { ...wallet, ready: true };
  }
  return wallet;
}

export interface Payer { address: string; smart: boolean; ready: boolean }

/** The person's own passkey account, if they have one. */
export async function smartAccount(userId: string): Promise<Payer | null> {
  const r = (await maybe(serviceDb().from("smart_accounts").select("address,ready").eq("user_id", userId).maybeSingle())) as
    { address: string; ready: boolean } | null;
  return r && { ...r, smart: true };
}

/** Where someone's money is: their passkey account, or the managed balance of a business that signs in by email. */
export async function payerFor(businessId: string, userId: string): Promise<Payer> {
  return (await smartAccount(userId)) ?? { address: (await ensureWallet(businessId)).address, smart: false, ready: true };
}

/** The managed balance a business had before its owner switched to a passkey, if it holds anything. */
export async function earlierBalance(businessId: string): Promise<{ address: string; amount: bigint } | null> {
  const w = (await maybe(serviceDb().from("wallets").select("address").eq("business_id", businessId).eq("ready", true).maybeSingle())) as { address: string } | null;
  const amount = w ? await usdcBalance(w.address) : 0n;
  return w && amount > 0n ? { address: w.address, amount } : null;
}

export async function customerKeypair(businessId: string): Promise<Keypair> {
  const row = (await must(
    serviceDb().from("wallet_keys").select("ciphertext").eq("business_id", businessId).single(),
  )) as { ciphertext: string };
  return Keypair.fromSecret(decryptSecret(row.ciphertext, stellarEnv.read().WALLET_ENCRYPTION_KEY, businessId));
}

/** Opens the account on testnet and lets it hold USDC. Both steps can be repeated. */
export async function activate(kp: Keypair) {
  await assertTestnet();
  const server = rpcServer();
  let account: Account;
  try {
    account = await server.getAccount(kp.publicKey());
  } catch {
    const url = new URL(stellarEnv.read().STELLAR_FRIENDBOT_URL);
    url.searchParams.set("addr", kp.publicKey());
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    // 400 also means "already funded", which the next read confirms.
    if (!res.ok && res.status !== 400) throw new Error(`Test network could not open the account (${res.status})`);
    account = await retry(() => server.getAccount(kp.publicKey()), 10);
  }
  const hasTrustline = async () => {
    const r = await server.getAssetBalance(kp.publicKey(), usdc(), NETWORK_PASSPHRASE);
    if (!r.balanceEntry) throw new Error("The account cannot hold USDC yet");
  };
  if (await hasTrustline().then(() => true, () => false)) return;
  const tx = new TransactionBuilder(account, { fee: String(Number(BASE_FEE) * 100), networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(Operation.changeTrust({ asset: usdc() })).setTimeout(60).build();
  tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error("Test network refused the account setup");
  await retry(hasTrustline, 20);
}

export async function usdcBalance(address: string): Promise<bigint> {
  await assertTestnet();
  const r = await rpcServer().getAssetBalance(address, usdc(), NETWORK_PASSPHRASE);
  return BigInt(r.balanceEntry?.amount ?? 0);
}

export async function retry<T>(fn: () => Promise<T>, times: number, waitMs = 1000): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= times) throw e;
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}
