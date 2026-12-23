import type { TxKind } from "./types";

/** Transactions from one full run on public Stellar testnet. Anyone can look each one up. */
export const RECORDED_RUN: { date: string; contract: string; txs: { kind: TxKind; amount: number; hash: string }[] } = {
  date: "23 December 2026",
  contract: "CBLEC6HQ4HZGFHRSHZNS4BE7JHG7SLVDFU233KF2M7EV2NV6KBXJNUTQ",
  txs: [
    { kind: "create_account", amount: 0, hash: "fdad6e95761ce2c23ed3097190332b2f98c7c1065f66e0e7defe58236395450b" },
    { kind: "top_up", amount: 200000000, hash: "c31e753e93c6a7bafea0a6de0c0804ac183af3f558f5e79962c3343295de7cd1" },
    { kind: "create_job", amount: 0, hash: "427506f3d3b39fb4df778faf13a9a0c893375de121f7ca3a871b5068ad2bc9fe" },
    { kind: "fund", amount: 150000000, hash: "be069adc8b8134e714c5be508d9607015742fe73c8e742bec665b24ccd236fbd" },
    { kind: "spend", amount: 500000, hash: "0e80aae41279e69dd69cac6bef1aa0571228637815f168593e514ecfcf40a00b" },
    { kind: "service_payment", amount: 500000, hash: "0ebb9e45cc2e54b650b30d967b0b98fd3d47308a93662c81fac3adfc5e0faf9a" },
    { kind: "deliver", amount: 0, hash: "442515c80bb4e7fc5b0b142afe1a530bc688a96218d36ffa3bbec69e8bb93622" },
    { kind: "accept", amount: 149500000, hash: "657f2fd217bfaf8c547d300d65d04a6183afa6e1f97d082af4ed61d0d8ae2cdf" },
  ],
};
