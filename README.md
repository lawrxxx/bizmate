# BizMate

**BizMate is an AI-powered services company for small businesses.** An owner says what they need. Behind one front desk, a research analyst, a content strategist, a graphic designer and a web developer, all AI agents, plan it, do it and hand it over. The payment waits in a Soroban escrow on Stellar until the owner accepts the work.

It is a hackathon prototype for Stellar Hacks: Full Orbit. It runs only on **Stellar testnet**, with test USDC that has no value, and isn't trading as a business.

**Live:** https://bizmate-two.vercel.app, starting with [how the demo works](https://bizmate-two.vercel.app/demo)

## The problem, and who it's for

A restaurant about to open needs a website. That means someone to look at the market, write the words, draw the logo and build the pages. The owner either hires those people and keeps them in step, or does it after closing time with a handful of AI tools, carrying everything from one to the next.

BizMate takes the whole job for one price. That raises a new question: if AI agents do the work and can spend money along the way, what stops them from spending too much, paying the wrong person, or being paid for nothing?

**Stellar answers it.** The limits are in a contract, not in a prompt:

- The customer's payment is locked to one job, with a spending limit fixed before any work starts.
- An agent can ask to buy something. Fixed rules and an AI CFO review it, and then the contract checks it again. No agent holds a key.
- The backend key that runs jobs can't go over the limit, pay an account that isn't on the list, pay the same request twice, or release the payment to us. Only the customer's acceptance does that, or a dispute decision, which takes a separate key. In this prototype both keys sit on the same server (see [Limits](#limits)).
- The customer approves with a passkey on a Stellar smart account. There is no wallet to install and no seed phrase.

## Check it in two minutes

1. **Try to break the rules.** On [the demo page](https://bizmate-two.vercel.app/demo#limits), ask a funded testnet contract to overspend, and read its answer.
2. **Run the money flow yourself.** No keys, `.env`, database or faucet. It takes a bit over a minute:

   ```
   npm install
   npm run demo
   ```

   It deploys the escrow from this repository to public testnet, takes one job to acceptance and one to a refund, tries to break the rules in between, and prints an explorer link for every step. It fails if the contract lets anything through.
3. **Look up the recorded run** below.

## What works, and what doesn't yet

| | Status |
| --- | --- |
| Escrow contract: fund, limited spending, deliver, accept, dispute, refund, reclaim | Works on public testnet. 15 contract tests |
| Passkey sign-up, smart account and passkey-approved payments | Works on public testnet, tested in a browser with a virtual passkey. Not yet tried on a real phone |
| Agent spending: rules, AI CFO, budget lock, contract, x402 payment | Works on public testnet |
| The x402 seller | Run by us. The app sells the page check to itself through a separate address. The check and the payment are real |
| The four agents, from request to finished website | The code runs end to end, but so far only with **scripted model answers**. It has not been run with a live AI model yet |
| Sign-in and jobs on the live site | **Not switched on yet.** It has no database or keys. The demo page and the contract check work |
| Audit | None. Not for real money |

## On-chain references

All on Stellar testnet.

| Contract | Address |
| --- | --- |
| Escrow, for the live site | [`CABUPVSGSGDR62YB2BML72CI5SVVSPBUJ7VR3E6JYO3QRU524W5GHN5V`](https://stellar.expert/explorer/testnet/contract/CABUPVSGSGDR62YB2BML72CI5SVVSPBUJ7VR3E6JYO3QRU524W5GHN5V) |
| Account recovery, for the live site | [`CCAWU44JHSFK7HPPGUMBPJWTRZERK7TWUNBIBT2ACX46VPXYLVU72U5B`](https://stellar.expert/explorer/testnet/contract/CCAWU44JHSFK7HPPGUMBPJWTRZERK7TWUNBIBT2ACX46VPXYLVU72U5B) |
| Escrow, used by the recorded run | [`CBLEC6HQ4HZGFHRSHZNS4BE7JHG7SLVDFU233KF2M7EV2NV6KBXJNUTQ`](https://stellar.expert/explorer/testnet/contract/CBLEC6HQ4HZGFHRSHZNS4BE7JHG7SLVDFU233KF2M7EV2NV6KBXJNUTQ) |
| Escrow, with the open job on the demo page | [`CBNUGCN456IOQVELB2GRHZ4XEK5P4PGQ3GQJ4MKUOHHXG4TGAOMJJIR2`](https://stellar.expert/explorer/testnet/contract/CBNUGCN456IOQVELB2GRHZ4XEK5P4PGQ3GQJ4MKUOHHXG4TGAOMJJIR2) |
| Passkey checker, by OpenZeppelin | [`CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) |

**The recorded run.** One restaurant website job through the whole app on 23 December 2026, driven by the browser test with scripted model answers and paid in Circle's testnet USDC:

| Step | Amount | Transaction |
| --- | --- | --- |
| Customer's smart account opened |  | [`fdad6e9576…`](https://stellar.expert/explorer/testnet/tx/fdad6e95761ce2c23ed3097190332b2f98c7c1065f66e0e7defe58236395450b) |
| Test USDC added | 20.00 | [`c31e753e93…`](https://stellar.expert/explorer/testnet/tx/c31e753e93c6a7bafea0a6de0c0804ac183af3f558f5e79962c3343295de7cd1) |
| Job registered with the escrow |  | [`427506f3d3…`](https://stellar.expert/explorer/testnet/tx/427506f3d3b39fb4df778faf13a9a0c893375de121f7ca3a871b5068ad2bc9fe) |
| Customer funds the escrow | 15.00 | [`be069adc8b…`](https://stellar.expert/explorer/testnet/tx/be069adc8b8134e714c5be508d9607015742fe73c8e742bec665b24ccd236fbd) |
| Escrow releases money for the agent's purchase | 0.05 | [`0e80aae412…`](https://stellar.expert/explorer/testnet/tx/0e80aae41279e69dd69cac6bef1aa0571228637815f168593e514ecfcf40a00b) |
| x402 service paid | 0.05 | [`0ebb9e45cc…`](https://stellar.expert/explorer/testnet/tx/0ebb9e45cc2e54b650b30d967b0b98fd3d47308a93662c81fac3adfc5e0faf9a) |
| Work marked as delivered |  | [`442515c80b…`](https://stellar.expert/explorer/testnet/tx/442515c80bb4e7fc5b0b142afe1a530bc688a96218d36ffa3bbec69e8bb93622) |
| Customer accepts, escrow settles | 14.95 | [`657f2fd217…`](https://stellar.expert/explorer/testnet/tx/657f2fd217bfaf8c547d300d65d04a6183afa6e1f97d082af4ed61d0d8ae2cdf) |

## How it works

```
Customer ── app ── coordinator ── research ── words ── design ── website
              │                                                     │ asks to buy something
              │                              rules ── AI CFO ── budget lock
              │ passkey approval                                    │ approved
              └────────────── Soroban escrow on Stellar ────────────┴── x402 payment
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the diagrams, the money path, sign-in, the contract's roles and the database. [docs/DEMO.md](docs/DEMO.md) is a script for showing it.

| Where | What |
| --- | --- |
| `contracts/escrow`, `contracts/recovery` | The two Soroban contracts and their tests |
| `src/server/agents` | The coordinator and the four agents |
| `src/server/finance` | Spending rules, AI CFO, x402 buyer and seller |
| `src/server/stellar` | Signing, sending and confirming transactions, smart accounts |
| `src/server/passkeys` | Passkey checks, sessions and approvals |
| `supabase/migrations` | Tables, money functions, access rules |

## How to run

### Just the contract

`npm install && npm run demo`. Needs Node 22+ and nothing else.

### The site without accounts

`npm install && npm run dev`, then open http://localhost:3000/demo. With no settings, sign-in stays off and the page says so. The live contract check works.

### The whole app

You need Node 22+, a Supabase project (free plan) and an AI model key. Google AI Studio and Groq have free tiers.

1. `npm install && cp .env.example .env.local`
2. **Supabase.** Create a project and copy its URL and keys into `.env.local`. Apply the migrations with `npx supabase link` and `npx supabase db push`, or paste the files into the SQL editor one at a time, in order. Under Authentication, turn off new user sign-ups. The app creates accounts itself, so this only closes a side door.

   Only if you want `EMAIL_SIGN_IN=on`: leave sign-ups on, and under Authentication > URL Configuration set the site URL to your `APP_URL` and add `<APP_URL>/auth/confirm` as a redirect URL. Under Authentication > Email Templates, change the Magic Link template so it shows the code, for example `Your BizMate code is {{ .Token }}`. Codes must be 6 digits long (Authentication > Providers > Email). Recovery depends on both. For offline work, `npx supabase start` gives you a local copy.
3. **App and model.** Set `APP_URL`, `CRON_SECRET` (`openssl rand -hex 32`), `LLM_PROVIDER` and `LLM_API_KEY`.
4. **Stellar.** `npm run setup:stellar` opens testnet accounts, deploys the contracts and prints the lines to add. If you already have a deployment, `npm run setup:stellar -- passkeys` adds only what passkeys need. Keep the admin and treasury keys it prints offline.
5. **Test USDC.** Go to [faucet.circle.com](https://faucet.circle.com), choose Stellar Testnet and send USDC to the float address the script printed. That powers the "Add 20.00 test USDC" button, 20 at a time, so top it up before a judging session. Without a float, customers can use the faucet themselves.
6. `npm run dev`
7. **Staff.** Sign up in the app, then run this in the SQL editor. Roles are `support`, `finance` and `admin`.
   ```sql
   select id, full_name, created_at from profiles order by created_at;
   insert into staff (user_id, role) values ('the id from your row', 'admin');
   ```
8. **Outside services.** In the staff area, open Money and add the page check service. The form is filled in for you. Until then agents can't buy anything, and jobs work without it, but the demo won't show the AI CFO.

## Deploy to Vercel

1. Import the repository. The framework is detected and no build settings are needed.
2. Add everything from `.env.local` as environment variables, with `APP_URL` set to the production address (`https://…`).
   Passkeys belong to that address. If it changes later, everyone's passkeys stop working, so settle on the address before sharing the demo.
3. Apply new migrations before deploying code that needs them. With email on, also update the site URL and redirect URL in Supabase, keep email confirmation on, and connect your own SMTP server, because Supabase's built-in sender is limited to a few emails an hour.
4. Turn Fluid compute on (the default) so functions can run for up to 300 seconds.
5. Deployment Protection must not cover the production address, because the worker calls the app at `APP_URL`.
6. If you added a page check service locally, add it again with the production address.

`vercel.json` holds a daily cron, the most the Hobby plan allows. On Pro, change it to every few minutes. Vercel sends `CRON_SECRET` by itself.

## Tests

| Command | Covers | Needs |
| --- | --- | --- |
| `npm run demo` | The escrow contract on public testnet | Internet |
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
- Stellar resets testnet from time to time. After a reset, run `npm run setup:stellar` again and re-record the run in `src/lib/recorded-run.ts` and the open job in `src/lib/guard-job.ts` (`npm run demo -- --leave-open`).
