/** Local network only: a stand-in USDC issuer, its token contract, and a stocked float. */
import { Asset, BASE_FEE, Keypair, Networks, Operation, TransactionBuilder, rpc } from "@stellar/stellar-sdk";
const RPC = process.env.STELLAR_RPC_URL!;
if (!RPC?.startsWith("http://localhost")) throw new Error("Only for a local network");
const server = new rpc.Server(RPC, { allowHttp: true });
const issuer = Keypair.fromSecret(process.env.LOCAL_ISSUER_SECRET!);
const asset = new Asset("USDC", issuer.publicKey());
async function send(op: Parameters<TransactionBuilder["addOperation"]>[0], prepare: boolean) {
  let tx = new TransactionBuilder(await server.getAccount(issuer.publicKey()), { fee: String(+BASE_FEE * 100), networkPassphrase: Networks.TESTNET }).addOperation(op).setTimeout(60).build();
  if (prepare) tx = await server.prepareTransaction(tx);
  tx.sign(issuer);
  const s = await server.sendTransaction(tx);
  const r = await server.pollTransaction(s.hash, { attempts: 30 });
  if (r.status !== "SUCCESS") throw new Error(`${s.status} ${r.status}`);
}
const cmd = process.argv[2];
if (cmd === "deploy") {
  await fetch(`${process.env.STELLAR_FRIENDBOT_URL}?addr=${issuer.publicKey()}`);
  await new Promise((r) => setTimeout(r, 6000));
  await send(Operation.createStellarAssetContract({ asset }), true);
} else await send(Operation.payment({ destination: process.argv[3]!, asset, amount: process.argv[4] ?? "10000" }), false);
console.log("ok", cmd);
