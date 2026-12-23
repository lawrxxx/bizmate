import type { TxKind } from "./types";

/** Transactions from one full run on public Stellar testnet. Anyone can look each one up. */
export const RECORDED_RUN: { date: string; contract: string; txs: { kind: TxKind; amount: number; hash: string }[] } = {
  date: "23 December 2026",
  contract: "CBLEC6HQ4HZGFHRSHZNS4BE7JHG7SLVDFU233KF2M7EV2NV6KBXJNUTQ",
  txs: [
    { kind: "create_account", amount: 0, hash: "b2617aa4899edd6a5c000b4bb958be9a89aa508e65c8e9d420f96264b6ee3e8d" },
    { kind: "top_up", amount: 200000000, hash: "d209b070756d93b7ad43db0d725f04707f6b928feda1ee1528f3a71f5047dedc" },
    { kind: "create_job", amount: 0, hash: "fea96d1795b79127576114f9f83dbdb68fdc54c226e536f90c5d36a7721fa465" },
    { kind: "fund", amount: 150000000, hash: "104bc6da76b539eac5d5b90efd9b74248f8297ede1220e7dd288e977db005669" },
    { kind: "spend", amount: 500000, hash: "9990334f526c7dbe4031af39b3e1209ab927e238c3490dfb4683fe052accbde2" },
    { kind: "service_payment", amount: 500000, hash: "08988a3db6ff11071c385923070ccf73136d7dab09c9343dc340940dd9e1b78e" },
    { kind: "deliver", amount: 0, hash: "a7833e640ecb30e624059b5a3185ca8478c7641998a29553fa9379495848faca" },
    { kind: "accept", amount: 149500000, hash: "7fdf2aef201d9f278e7d0f5d7919b394efdf60fc042d3aa0bf2a88d158ec0cd7" },
  ],
};
