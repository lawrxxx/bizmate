# Demo script

About three minutes. Everything on-chain is Stellar testnet.

## Before you start

- The site needs its database, keys and AI model switched on. [`/demo`](https://bizmate-two.vercel.app/demo) shows what is on under "On this copy right now". If sign-in is off, use the short version below.
- Check that the test USDC float has enough: 20 for each new account.
- Add the page check service in the staff area, or no agent will ask to spend.
- Use a browser and device with passkeys. A real AI model takes minutes to build a site, so have a finished job open in another tab.

## The full version

1. **The problem (20 seconds).** Front page. "A restaurant is about to open and needs a website. Today the owner hires four people or juggles four tools. BizMate takes the whole job."
2. **Sign up.** Any name, then unlock the device. "That passkey now controls a smart account on Stellar. No wallet, no seed phrase."
3. **Ask.** Use the sample business, Fennel Row, and send the sample request as it is.
4. **The proposal.** One price, 15.00 test USDC, and what comes with it. Accept it.
5. **Fund the job.** Add test USDC, then approve with the passkey. Point at the On-chain panel: the escrow itself says it holds 15.00, and the transaction opens in the explorer.
6. **The team works.** Research, words, design, website, each building on the last.
7. **An agent asks to spend.** Under Agent spending, open the rules. "Eleven fixed rules, then the AI CFO, then the contract. The agent never had a key."
8. **Try to overspend.** On `/demo`, ask the contract to pay an unknown address, then to spend 5.00. "This is as if you had stolen the key that runs our jobs. It still says no."
9. **Accept.** Open the finished website, then accept with the passkey. The escrow pays out what is left and the job closes.

## The short version, with nothing switched on

1. The problem, on the front page.
2. `npm run demo` in a terminal: a fresh contract, two jobs, and every rule tested, on public testnet.
3. "Try to overspend" on `/demo`.
4. The recorded run on `/demo`. Open the funding and settlement transactions in the explorer. Say that the model's answers were scripted in that run.

## Questions to expect

- **Why a blockchain?** The customer has to trust us, and our AI, with much less. A job's limits are public, fixed before it is paid for, and we can't go over them.
- **Can the AI be talked into a bad payment?** It can ask. The rules, the budget lock and the contract don't read its reasons.
- **What if the work is bad?** The customer asks for changes or reports a problem. A report locks the escrow until a person decides.
- **Who sells the page check?** We do, for now. The x402 payment is real, and the seller has its own address.
- **What isn't done?** See the table in the [README](../README.md#what-works-and-what-doesnt-yet).
