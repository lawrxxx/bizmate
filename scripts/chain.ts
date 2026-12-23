/** What the command line scripts share: talking to Stellar testnet, and only testnet. */
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Address, Asset, BASE_FEE, Keypair, Networks, Operation, TransactionBuilder, rpc, scValToNative, type xdr } from "@stellar/stellar-sdk";
import { isTestIssuer, isTestnetUrl } from "../src/lib/testnet";

const env = process.env;
const RPC = env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
const FRIENDBOT = env.STELLAR_FRIENDBOT_URL || "https://friendbot.stellar.org";
const ISSUER = env.USDC_ISSUER || "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const usdc = new Asset("USDC", ISSUER);
export const server = new rpc.Server(RPC, { allowHttp: RPC.startsWith("http://localhost") });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function assertTestnet() {
  if (![RPC, FRIENDBOT].every(isTestnetUrl) || !isTestIssuer(ISSUER)) throw new Error("This script only runs on Stellar testnet, with a testnet USDC issuer");
  if ((await server.getNetwork()).passphrase !== Networks.TESTNET) throw new Error("This script only runs on testnet");
}

export async function open(kp: Keypair) {
  const exists = () => server.getAccount(kp.publicKey()).then(() => true, () => false);
  if (await exists()) return;
  const r = await fetch(`${FRIENDBOT}?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`Friendbot answered ${r.status}: ${await r.text()}`);
  for (let i = 0; i < 20; i++) {
    if (await exists()) return;
    await wait(1000);
  }
  throw new Error("The account did not appear");
}

/** Sends one operation and waits until the network has confirmed it. */
export async function send(kp: Keypair, op: xdr.Operation, soroban = true) {
  let tx = new TransactionBuilder(await server.getAccount(kp.publicKey()), { fee: String(Number(BASE_FEE) * 100), networkPassphrase: Networks.TESTNET })
    .addOperation(op).setTimeout(120).build();
  if (soroban) tx = await server.prepareTransaction(tx);
  tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`Refused: ${JSON.stringify(sent.errorResult)}`);
  const r = await server.pollTransaction(sent.hash, { attempts: 60 });
  if (r.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`Transaction ${sent.hash} ended as ${r.status}`);
  return r;
}

export const artifact = (name: string) => readFileSync(new URL(`../contracts/artifacts/${name}`, import.meta.url));

/** Uploads contract code unless the network already has it. */
export async function upload(kp: Keypair, wasm: Buffer): Promise<Buffer> {
  const hash = createHash("sha256").update(wasm).digest();
  if (!(await server.getContractWasmByHash(hash).then(() => true, () => false))) await send(kp, Operation.uploadContractWasm({ wasm }));
  return hash;
}
export async function deploy(kp: Keypair, wasmHash: Buffer, constructorArgs: xdr.ScVal[] = []) {
  const made = await send(kp, Operation.createCustomContract({ address: new Address(kp.publicKey()), wasmHash, salt: randomBytes(32), constructorArgs }));
  return scValToNative(made.returnValue!) as string;
}
