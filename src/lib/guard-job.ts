/**
 * A funded job left open on public testnet, so anyone can ask the escrow
 * contract to break its own rules on /demo. The keys were thrown away when it
 * was made, so nobody can change it. After a testnet reset, run
 * `npm run demo -- --leave-open` and paste the new values here.
 */
export const GUARD_JOB = {
  contract: "CBNUGCN456IOQVELB2GRHZ4XEK5P4PGQ3GQJ4MKUOHHXG4TGAOMJJIR2",
  job: "f199d438becb6f2398ce008af51fa61a7a2106e2cd506079c33127ae9e39069c",
  paid: "38aa5f75edaa2766d8321ffe0a721f69388f6789e4b556dd1a055109ad2ad6db",
  operator: "GA4ACCKQOL3GHPZZHJ6CKKWFRF5FYI5WNTWT3PJYSHG5CHTQTLZDPO4X",
  payee: "GDNMQMTXLNJLLZBATNUBYXPOR7XPXY6BG7MOI3DJR6BJQUBMDPSCKBEY",
  stranger: "GCN6SFJ5EOAI64QQ63V3TMXRZYOLKHEPURYV2247PTD3255ZVXOLJAYR",
};

/** Fixed questions, so visitors choose one and never send the network anything of their own. */
export const ATTEMPTS = [
  { id: "small", ask: "Buy a page check for 0.05", why: "It fits every limit and goes to the account on the contract's list." },
  { id: "twice", ask: "Pay an earlier purchase again", why: "Each payment has its own number, and the contract accepts a number once, ever." },
  { id: "stranger", ask: "Send 0.05 to an unknown address", why: "Money can only go to accounts the contract has on its list. Adding one takes a separate key the app doesn't hold." },
  { id: "large", ask: "Spend 5.00 in one go", why: "One payment on this job can't be more than 0.75." },
  { id: "budget", ask: "Spend another 0.50", why: "That is a normal size, but this job has only 0.25 left of the 1.50 agents may spend." },
  { id: "release", ask: "Pay ourselves before the work is done", why: "The payment can't be released until work has been delivered, and then only with the customer's signature." },
] as const;
export type AttemptId = (typeof ATTEMPTS)[number]["id"];
export type AttemptAnswer = { state: "allowed" | "refused"; rule: string | null; ledger: number } | { state: "unavailable" };
