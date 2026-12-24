# BizMate

**BizMate is an AI-powered services company for small businesses.** An owner says what they need. Behind one front desk, a research analyst, a content strategist, a graphic designer and a web developer, all AI agents, plan it, do it and hand it over. The payment waits in a Soroban escrow on Stellar until the owner accepts the work.

It is a working prototype, built for Stellar Hacks: Full Orbit. It runs only on **Stellar testnet**, with test USDC that has no cash value.

**Live:** https://bizmate-two.vercel.app

![A finished website job in BizMate: the delivered website and logo files, the escrow's transactions on Stellar testnet, and the AI CFO's decision on the agent's purchase](docs/images/finished-job.png)

*A finished job for a made-up restaurant, from one of our own runs with live AI agents.*

## The problem, and who it's for

A restaurant about to open needs a website. That means someone to look at the market, write the words, draw the logo and build the pages. The owner either hires those people and keeps them in step, or does it after closing time with a handful of AI tools, carrying everything from one to the next.

BizMate takes the whole job for one price. That raises a new question: if AI agents do the work and can spend money along the way, what stops them from spending too much, paying the wrong person, or being paid for nothing?

**Stellar answers it.** The limits are in a contract, not in a prompt:

- The customer's payment is locked to one job, with a spending limit fixed before any work starts.
- An agent can ask to buy something. Fixed rules and an AI CFO review it, and then the contract checks it again. No agent holds a key.
- The backend key that runs jobs can't go over the limit, pay an account that isn't on the list, pay the same request twice, or release the payment to us. Only the customer's acceptance does that, or a dispute decision, which takes a separate key. In this prototype both keys sit on the same server (see [Limits](#limits)).
- The customer approves with a passkey on a Stellar smart account. There is no wallet to install and no seed phrase.

## Use it

There is one product and one way through it. Create an account with a passkey, describe your business, ask for work, pay into escrow on Stellar testnet, and accept the result. [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md) goes through it step by step.

Nothing is simulated. If the AI service, the payment network or the database isn't connected, the app says so and stops there.

## What works, and what doesn't yet

| | Status |
| --- | --- |
| Escrow contract: fund, limited spending, deliver, accept, dispute, refund, reclaim | Works on public testnet. 15 contract tests |
| Passkey sign-up, smart account and passkey-approved payments | Works on public testnet. Our automated tests use a virtual passkey, and invited testers have signed up and paid with their own on the live site |
| Agent spending: rules, AI CFO, budget lock, contract, x402 payment | Works on public testnet |
| The x402 seller | Run by us. The app sells the page check to itself through a separate address. The check and the payment are real |
| The four agents, from request to finished website | Works with live Gemini models, in about two to five minutes a job. Artwork is the weakest part, and depends on which model answers |
| The live site | Works from sign-up to payout, with live AI agents that can buy the page check. On Gemini's free tier, busy times mean retries and slower jobs |
| Audit | None. Not for real money |

## On-chain references

All on Stellar testnet.

| Contract | Address |
| --- | --- |
| Escrow, for the live site | [`CABUPVSGSGDR62YB2BML72CI5SVVSPBUJ7VR3E6JYO3QRU524W5GHN5V`](https://stellar.expert/explorer/testnet/contract/CABUPVSGSGDR62YB2BML72CI5SVVSPBUJ7VR3E6JYO3QRU524W5GHN5V) |
| Account recovery, for the live site | [`CCAWU44JHSFK7HPPGUMBPJWTRZERK7TWUNBIBT2ACX46VPXYLVU72U5B`](https://stellar.expert/explorer/testnet/contract/CCAWU44JHSFK7HPPGUMBPJWTRZERK7TWUNBIBT2ACX46VPXYLVU72U5B) |
| Escrow, used by the run below | [`CBLEC6HQ4HZGFHRSHZNS4BE7JHG7SLVDFU233KF2M7EV2NV6KBXJNUTQ`](https://stellar.expert/explorer/testnet/contract/CBLEC6HQ4HZGFHRSHZNS4BE7JHG7SLVDFU233KF2M7EV2NV6KBXJNUTQ) |
| Passkey checker, by OpenZeppelin | [`CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) |

**A full run with live AI agents.** One restaurant website job, from sign-up to settlement, on public testnet on 23 December 2026. Gemini did the work and the payments were in Circle's testnet USDC. We ran it ourselves, driving the browser with a script and a virtual passkey, on a copy of the app that couldn't reach the research sources, so the research report says it had none:

| Step | Amount | Transaction |
| --- | --- | --- |
| Customer's smart account opened |  | [`4e7636009d…`](https://stellar.expert/explorer/testnet/tx/4e7636009d095d1a3122c8b5dc7851a66820034e3a6dd90b2107d8144491e7af) |
| Test USDC added | 20.00 | [`5878267629…`](https://stellar.expert/explorer/testnet/tx/5878267629030088b1a5522b7dc117e140be1ac96f189203f31c448bc663ca61) |
| Job registered with the escrow |  | [`1ce7393e51…`](https://stellar.expert/explorer/testnet/tx/1ce7393e514a17aabb29db898ac6913e1727206e7a19045b4ed487de09203fba) |
| Customer funds the escrow | 15.00 | [`6403a5d6fd…`](https://stellar.expert/explorer/testnet/tx/6403a5d6fd43c7941e747a6c805cb8c30d13efb82ec0c131177408e6a70e0fd1) |
| Escrow releases money for the agent's purchase | 0.05 | [`4c6c59d6f1…`](https://stellar.expert/explorer/testnet/tx/4c6c59d6f155b84f1d9b1acdb3f3e5aa3e84bde9ef4814416ebcc976908d89d8) |
| x402 service paid | 0.05 | [`ba16a15e48…`](https://stellar.expert/explorer/testnet/tx/ba16a15e48ef76f152a0da1fdedc4494e9275c0d20f414d98bc2b1ba3509588e) |
| Work marked as delivered |  | [`054d98e5c6…`](https://stellar.expert/explorer/testnet/tx/054d98e5c601218c003ba615c8c44d17acf0f757e9b134d66477f0576edf64ec) |
| Customer accepts, escrow settles | 14.95 | [`da82f962a0…`](https://stellar.expert/explorer/testnet/tx/da82f962a0aa7af9f74e7b0b77cb2e92a205393f3e37ef5a3bb08ba2b7b24911) |

**Three invited testers used the live site** on 23 December 2026, each on their own account. They asked for a website, a Facebook content plan and market research. All three went from sign-up to payout, and none asked for changes. Two told us afterwards:

> "It was seamless and I loved my results." (website)

> "I liked what it made for me, I will be using it." (content plan)

**The website job from those tests** is the one where an agent spent money. The web developer agent asked to buy a page check, the AI CFO approved it, and the contract released the money: [15.00 paid into escrow](https://stellar.expert/explorer/testnet/tx/71aecc501145a6b75d8d2b7949bda23b00937307e6ea8ed8258d6208e047c095), [0.05 released for the agent](https://stellar.expert/explorer/testnet/tx/f0977b7187cfda0a847c0f9d23ee94ebbe4e1a10d4a56f5272b73d813f293c6b), [0.05 paid to the service over x402](https://stellar.expert/explorer/testnet/tx/ea83c89c820d81aa2e426103820aa23b228898902fd2c7ca4242f863ab77f052), [work delivered](https://stellar.expert/explorer/testnet/tx/2b3e80c98d97c060c98d43041da478bcd3b31942bbfb77dc5b1a6be2c08529d3) and [14.95 released on acceptance](https://stellar.expert/explorer/testnet/tx/e1fc810b158f9fcdb5e2b7952b1ffc309222e4c2d2bda8977bdb2b3117933d20). The other two payouts: [content plan, 3.00](https://stellar.expert/explorer/testnet/tx/2666e078cb3d6a717264762d40a39fab533a5e7ae24beec536541803b15acd5c) and [research, 3.00](https://stellar.expert/explorer/testnet/tx/1dbd428d3b6b331ed414a297e345d5efac298117a80ab35ddb22dbd3a7bf95b8).

**An earlier job on the live site**, a website for BizMate itself, went through to payout: [15.00 paid into escrow](https://stellar.expert/explorer/testnet/tx/8632d0e01d5c3899f290960a52f9ec9dc324ffbb248e11502ae044269c1688c0), [work delivered](https://stellar.expert/explorer/testnet/tx/62ce56fe4650eb45f173d91f6efdec0c424d3f1574acd850bac24a1e7e966570) and [15.00 released on acceptance](https://stellar.expert/explorer/testnet/tx/2948bd21d7151272d221c7732297c1f89b2c37a8ef3cce8795b36fa6b095c8ff). We ran that one with a script and a virtual passkey as well.

## How it works

```
Customer ── app ── coordinator ── research ── words ── design ── website
              │                                                     │ asks to buy something
              │                              rules ── AI CFO ── budget lock
              │ passkey approval                                    │ approved
              └────────────── Soroban escrow on Stellar ────────────┴── x402 payment
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the diagrams, the money path, sign-in, the contract's roles and the database. [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md) is a guide to using it.

| Where | What |
| --- | --- |
| `contracts/escrow`, `contracts/recovery` | The two Soroban contracts and their tests |
| `src/server/agents` | The coordinator and the four agents |
| `src/server/finance` | Spending rules, AI CFO, x402 buyer and seller |
| `src/server/stellar` | Signing, sending and confirming transactions, smart accounts |
| `src/server/passkeys` | Passkey checks, sessions and approvals |
| `supabase/migrations` | Tables, money functions, access rules |

## How to run

**Quickest: use the live site.** https://bizmate-two.vercel.app needs nothing installed. [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md) goes through a whole job.

**From a clone, with no keys or accounts.** This needs only Node 22+ and the internet:

```
git clone https://github.com/lawrxxx/bizmate && cd bizmate && npm install
npm run verify:escrow
```

It takes about a minute. It deploys a fresh copy of the escrow contract to Stellar testnet, runs one job to payout and refunds another, tries eight times to break the rules, and prints a link for each transaction. `npm run dev` also starts without any keys and shows the public pages, but sign-up stays closed until the setup below is done.

### The full app on your own machine

You need Node 22+, a Supabase project (free plan) and an AI model key. Google AI Studio and Groq have free tiers.

1. `npm install && cp .env.example .env.local`
2. **Supabase.** Create a project and copy its URL and keys into `.env.local`. Apply the migrations with `npx supabase link` and `npx supabase db push`, or paste the files into the SQL editor one at a time, in order. Under Authentication, turn off new user sign-ups. The app creates accounts itself, so this only closes a side door.

   Only if you want `EMAIL_SIGN_IN=on`: leave sign-ups on, and under Authentication > URL Configuration set the site URL to your `APP_URL` and add `<APP_URL>/auth/confirm` as a redirect URL. Under Authentication > Email Templates, change the Magic Link template so it shows the code, for example `Your BizMate code is {{ .Token }}`. Codes must be 6 digits long (Authentication > Providers > Email). Recovery depends on both. For offline work, `npx supabase start` gives you a local copy.
3. **App and model.** Set `APP_URL`, `CRON_SECRET` (`openssl rand -hex 32`), `LLM_PROVIDER` and `LLM_API_KEY`. When a model is overloaded or over its limit, the next one in line is used. Google's free tier allowed 20 requests a day on the best default model when we tested, about two jobs, so turn on billing if other people will use the app.
4. **Stellar.** `npm run setup:stellar` opens testnet accounts, deploys the contracts and prints the lines to add. If you already have a deployment, `npm run setup:stellar -- passkeys` adds only what passkeys need. Keep the admin and treasury keys it prints offline.
5. **Test USDC.** Go to [faucet.circle.com](https://faucet.circle.com), choose Stellar Testnet and send USDC to the float address the script printed. That powers the "Add 20.00 test USDC" button, 20 at a time, so top it up before a judging session. Without a float, customers can use the faucet themselves.
6. `npm run dev`, then open http://localhost:3000. Once it's set up, this is the only command you need.
7. **Staff.** Sign up in the app, then run this in the SQL editor. Roles are `support`, `finance` and `admin`.
   ```sql
   select id, full_name, created_at from profiles order by created_at;
   insert into staff (user_id, role) values ('the id from your row', 'admin');
   ```
8. **Outside services.** In the staff area, open Money and add the page check service. The form is filled in for you. Until then jobs work, but agents can't buy anything, so the AI CFO has nothing to review.

## Deploy to Vercel

1. Import the repository. The framework is detected and no build settings are needed.
2. Add everything from `.env.local` as environment variables, with `APP_URL` set to the production address (`https://…`).
   Passkeys belong to that address. If it changes later, everyone's passkeys stop working, so settle on the address before sharing it.
3. Apply new migrations before deploying code that needs them. With email on, also update the site URL and redirect URL in Supabase, keep email confirmation on, and connect your own SMTP server, because Supabase's built-in sender is limited to a few emails an hour.
4. Turn Fluid compute on (the default) so functions can run for up to 300 seconds.
5. Deployment Protection must not cover the production address, because the worker calls the app at `APP_URL`.
6. If you added a page check service locally, add it again with the production address.

`vercel.json` holds a daily cron, the most the Hobby plan allows. On Pro, change it to every few minutes. Vercel sends `CRON_SECRET` by itself.

## Tests

| Command | Covers | Needs |
| --- | --- | --- |
| `npm run verify:escrow` | The escrow contract from this repository, freshly deployed to public testnet: one job accepted, one refunded, and eight attempts to break the rules | Internet |
| `npm run test:contract` | The escrow and recovery contracts | Rust |
| `npm test` | Money maths, spending rules, checks on agent output, staying on testnet | Nothing |
| `npm run test:integration` | Data isolation, duplicate payments, budgets, crash recovery, disputes, passkeys, replayed and forged answers, sessions, account recovery | Local Supabase and Stellar |
| `npm run test:e2e` | The whole customer journey in a browser, with a virtual passkey device | Same, plus `npm run build` |

Also `npm run typecheck` and `npm run lint`.

For the local network: `docker run --rm -p 8000:8000 -e NETWORK_PASSPHRASE="Test SDF Network ; September 2015" stellar/quickstart --local`. Point `STELLAR_RPC_URL` at `http://localhost:8000/rpc`, `STELLAR_HORIZON_URL` at `http://localhost:8000` and `STELLAR_FRIENDBOT_URL` at `http://localhost:8000/friendbot`. Create a key pair to stand in for the USDC issuer and set `LOCAL_ISSUER_SECRET` and `USDC_ISSUER` to its two halves. With those variables exported, run:

```
npx tsx tests/support/local-usdc.ts deploy
npm run setup:stellar
npx tsx tests/support/local-usdc.ts pay <float address> 100000
```

Set `RECOVERY_DELAY_SECONDS=20` for the setup script so recovery tests don't wait two days. Set `EMAIL_SIGN_IN=on` for the main run. Then start the app without it and run the browser tests with `PASSKEY_ONLY=1` to check the way it ships. Codes are read from [Mailpit](https://mailpit.axllent.org) on port 8025, so point your local Supabase's email at it on port 1025.

The browser tests use a scripted stand-in for the AI model (`tests/support/llm-fixture.ts`) so they give the same result every time. Set `LLM_PROVIDER=openai-compatible`, `LLM_BASE_URL=http://localhost:4010/v1`, `LLM_MODEL=test-fixture` and any `LLM_API_KEY`. The app itself never uses it.

To rebuild the contract: `stellar contract build` in `contracts/` (stellar-cli 30 or newer).

## Limits

- The Smart Account Kit is unaudited, and so are both contracts in this repository. Get them audited before using real money.
- People who sign in by email still have a balance held by BizMate, with keys encrypted in the database. That is fine for test USDC only.
- With email on, someone who controls a customer's recovery email, and isn't noticed for two days, can get into the account. There is no message to the customer when a recovery starts, only the notice in the app, because the app has no email sender of its own.
- Someone who loses every passkey can't be let back in, unless email is on and they set a recovery email.
- The sponsor account sends one transaction at a time, about one every five seconds. Busy sites need several.
- The operator, arbiter and spender keys sit in the app's environment. The contract limits what they can do, but the arbiter key can decide disputes, so move it to a separate signer before using real money.
- If a deadline passes, the contract lets the customer take their money back (`reclaim`), but there is no button for it yet. Staff can refund from the job page.
- Uploaded files are kept for staff. Agents don't read them.
- Websites are delivered as files. Hosting, online shops and booking systems are out of scope.
- One business per account.
- Stellar resets testnet from time to time. After a reset, run `npm run setup:stellar` again. The links above stop working too.

## License

[MIT](LICENSE)
