# Walkthrough

One job, from sign-up to settlement, in the real app. Every account, file and transaction it makes is real, on Stellar testnet.

## Before you start

- The app needs its database, Stellar keys and AI model connected. See [How to run](../README.md#how-to-run).
- Use a browser and device with passkeys.
- The test USDC account needs 20 for each new customer. If it runs out, use Circle's faucet from the Payments page.
- Staff must have approved the page check service, or no agent will ask to spend.
- The agents take minutes to do a website, not seconds. You can close the page and come back.

## The steps

1. **Create an account.** Enter your name and unlock your device. The passkey you make controls a new smart account on Stellar. There is no wallet or seed phrase.
2. **Describe your business.** A new restaurant is a good one to try: what you cook, who it's for, where you are.
3. **Ask for a website.** Write it the way you'd say it.
4. **Read the proposal.** One price, what you'll get, and what we assumed. A website with its research, words and design comes to 15.00 test USDC.
5. **Pay into escrow.** Add test USDC, then approve with your passkey. The On-chain panel shows what the contract itself says it holds, with a link to the transaction.
6. **Follow the work.** The research comes first, the words and design start from it, and the website is built from both. Files appear as they are finished.
7. **See what an agent bought.** Agent spending shows the request, the eleven rules, the AI CFO's decision and the payment.
8. **Check the result.** Look through the website and pictures, and read the documents. Ask for changes, report a problem, or accept. The website files stay locked for now.
9. **Accept.** Approve with your passkey. The escrow pays out what is left, the website files and the full download unlock, and the job closes.

## If something doesn't work

The app says what stopped. A step that fails is tried four times, and then you can start it again yourself. A payment only counts as done when Stellar testnet has confirmed it.

## Questions to expect

- **Why a blockchain?** The customer has to trust us, and our AI, with much less. A job's limits are public, fixed before it is paid for, and we can't go over them. To test that, run `npm run verify:escrow`.
- **Can the AI be talked into a bad payment?** It can ask. The rules, the budget lock and the contract don't read its reasons.
- **What if the work is bad?** The customer asks for changes or reports a problem. A report locks the escrow until a person decides.
- **Who sells the page check?** We do, for now. The x402 payment is real, and the seller has its own address.
- **What isn't done?** See [Development status](../README.md#development-status) in the README.
