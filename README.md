# BizMate

BizMate does the work a small business would otherwise hire three or four people for: market research, writing, a logo and a website. You describe what you need and agree a price, and a team of AI agents gets on with it. Your payment sits in a Soroban escrow on Stellar, and we only get it once you've accepted the work.

We built it for Stellar Hacks: Full Orbit. It's a working prototype that runs on Stellar testnet only, so the USDC in it is test money and isn't worth anything.

Try it at https://bizmate-two.vercel.app

![A finished website job in BizMate: the delivered website and logo files, the escrow's transactions on Stellar testnet, and the AI CFO's decision on the agent's purchase](docs/images/finished-job.png)

*What a finished job looks like. The restaurant is made up. The job was one of our own test runs with the real AI agents.*

## Why I built it

I built BizMate because small business owners end up doing five jobs. They're good at baking or doing hair, and then they also have to be the writer, the designer and the web person. I wanted them to be able to ask once and get it all back finished.

## The problem, and who it's for

Say you're about to open a restaurant and you need a website. Before anyone can build it, somebody has to look at the market, write the words and draw a logo. You can hire those people and spend your time keeping them in step, or you can do it yourself after closing, copying things from one AI tool into the next.

BizMate is for the owner who would rather hand the whole thing over for one price. The catch is that you're now trusting AI agents with your money. They could overspend, pay the wrong person, or get paid for work you never received.

That's the part we use Stellar for. When you pay, the money is locked to your job in a contract, along with a spending limit set before any work starts. Agents never hold a key. If one wants to buy something, it has to ask: the request goes through a set of fixed rules, then an AI CFO, and then the contract checks it again.

Our own backend is limited too. Its key can't go over the limit, pay an account that isn't on the list, pay for the same request twice, or release the payment to us. That last one takes your approval, or a decision on a dispute, which uses a different key. (For now both keys live on the same server, which we'd change before real money was involved. See [Limits](#limits).)

You approve payments with a passkey, the same way you'd unlock your phone. There's no wallet to install and no seed phrase to write down.

## Use it

Create an account with a passkey, tell us about your business and ask for something. You'll get a proposal, pay into escrow with test USDC, and accept the work when you're happy with it. The [walkthrough](docs/WALKTHROUGH.md) covers each screen.

We don't fake any of it. If the AI service, Stellar or the database is down, the app tells you and stops.

## What works, and what doesn't yet

| | Status |
| --- | --- |
| Escrow contract (fund, limited spending, deliver, accept, dispute, refund, reclaim) | Working on testnet, with 15 contract tests |
| Passkey sign-up, smart accounts and approving payments | Working on testnet. Our automated tests use a virtual passkey, but the people who tested the live site used their own |
| Agent spending, from the rules through to the x402 payment | Working on testnet |
| The service the agents buy from | We run it ourselves, so the app is really paying a separate address of ours. The page check it buys and the payment are both real |
| The four agents | Working with live Gemini models. A job takes about two to five minutes. The artwork is the weakest part and varies with whichever model answers |
| The live site | Working from sign-up to payout. We're on Gemini's free tier, so at busy times it retries and jobs slow down |
| Security audit | Hasn't had one, so please don't put real money through it |

## On-chain references

These are all on Stellar testnet.

| Contract | Address |
| --- | --- |
| Escrow, for the live site | [`CABUPVSGSGDR62YB2BML72CI5SVVSPBUJ7VR3E6JYO3QRU524W5GHN5V`](https://stellar.expert/explorer/testnet/contract/CABUPVSGSGDR62YB2BML72CI5SVVSPBUJ7VR3E6JYO3QRU524W5GHN5V) |
| Account recovery, for the live site | [`CCAWU44JHSFK7HPPGUMBPJWTRZERK7TWUNBIBT2ACX46VPXYLVU72U5B`](https://stellar.expert/explorer/testnet/contract/CCAWU44JHSFK7HPPGUMBPJWTRZERK7TWUNBIBT2ACX46VPXYLVU72U5B) |
| Escrow, used by the run below | [`CBLEC6HQ4HZGFHRSHZNS4BE7JHG7SLVDFU233KF2M7EV2NV6KBXJNUTQ`](https://stellar.expert/explorer/testnet/contract/CBLEC6HQ4HZGFHRSHZNS4BE7JHG7SLVDFU233KF2M7EV2NV6KBXJNUTQ) |
| Passkey checker, by OpenZeppelin | [`CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) |

Here is one complete job, a restaurant website, that we ran on 23 December 2026. Gemini did the work and the payments used Circle's testnet USDC. A script drove the browser with a virtual passkey. That copy of the app couldn't reach the research sources, so its research report says it didn't have any.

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

The same day we invited three people to try the live site with their own accounts. One wanted a website, one a Facebook content plan and one some market research. All three got from sign-up to payout without asking for changes, and two of them told us what they thought:

> "It was seamless and I loved my results." (website)

> "I liked what it made for me, I will be using it." (content plan)

The website job is the one to look at if you want to see an agent spend money. The web developer agent asked to buy a page check, the AI CFO said yes, and the contract let it through: [15.00 paid into escrow](https://stellar.expert/explorer/testnet/tx/71aecc501145a6b75d8d2b7949bda23b00937307e6ea8ed8258d6208e047c095), [0.05 released for the agent](https://stellar.expert/explorer/testnet/tx/f0977b7187cfda0a847c0f9d23ee94ebbe4e1a10d4a56f5272b73d813f293c6b), [0.05 paid to the service over x402](https://stellar.expert/explorer/testnet/tx/ea83c89c820d81aa2e426103820aa23b228898902fd2c7ca4242f863ab77f052), [work delivered](https://stellar.expert/explorer/testnet/tx/2b3e80c98d97c060c98d43041da478bcd3b31942bbfb77dc5b1a6be2c08529d3) and [14.95 released on acceptance](https://stellar.expert/explorer/testnet/tx/e1fc810b158f9fcdb5e2b7952b1ffc309222e4c2d2bda8977bdb2b3117933d20). The other two payouts: [content plan, 3.00](https://stellar.expert/explorer/testnet/tx/2666e078cb3d6a717264762d40a39fab533a5e7ae24beec536541803b15acd5c) and [research, 3.00](https://stellar.expert/explorer/testnet/tx/1dbd428d3b6b331ed414a297e345d5efac298117a80ab35ddb22dbd3a7bf95b8).

Before that, we had the live site build a website for BizMate itself: [15.00 paid into escrow](https://stellar.expert/explorer/testnet/tx/8632d0e01d5c3899f290960a52f9ec9dc324ffbb248e11502ae044269c1688c0), [work delivered](https://stellar.expert/explorer/testnet/tx/62ce56fe4650eb45f173d91f6efdec0c424d3f1574acd850bac24a1e7e966570) and [15.00 released on acceptance](https://stellar.expert/explorer/testnet/tx/2948bd21d7151272d221c7732297c1f89b2c37a8ef3cce8795b36fa6b095c8ff). That was us with the script again.

## How it works

```
Customer ── app ── coordinator ── research ── words ── design ── website
              │                                                     │ asks to buy something
              │                              rules ── AI CFO ── budget lock
              │ passkey approval                                    │ approved
              └────────────── Soroban escrow on Stellar ────────────┴── x402 payment
```

If you want the detail, [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how money moves, how sign-in works, what each contract role can do and how the database is laid out. To find your way around the code:

| Where | What |
| --- | --- |
| `contracts/escrow`, `contracts/recovery` | The two Soroban contracts and their tests |
| `src/server/agents` | The coordinator and the four agents |
| `src/server/finance` | Spending rules, AI CFO, x402 buyer and seller |
| `src/server/stellar` | Signing, sending and confirming transactions, smart accounts |
| `src/server/passkeys` | Passkey checks, sessions and approvals |
| `supabase/migrations` | Tables, money functions, access rules |

## How to run

The easiest way is to open https://bizmate-two.vercel.app and follow the [walkthrough](docs/WALKTHROUGH.md).

If you'd rather run something yourself, you can test the escrow contract without setting up any keys or accounts. You just need Node 22+ and an internet connection:

```
git clone https://github.com/lawrxxx/bizmate && cd bizmate && npm install
npm run verify:escrow
```

This takes about a minute. It puts a new copy of the contract on testnet, takes one job through to payout, refunds another, and then tries to break the rules eight times. You get a link for every transaction.

`npm run dev` works at this point too, but you'll only see the public pages. Sign-up won't open until you've done the setup below.

### The full app on your own machine

You'll need Node 22+, a Supabase project (the free plan is fine) and a key for an AI model. Google AI Studio and Groq both have free tiers.

1. `npm install && cp .env.example .env.local`
2. Create a Supabase project and copy its URL and keys into `.env.local`. Apply the migrations with `npx supabase link` and `npx supabase db push`, or paste the files into the SQL editor one at a time, in order. Under Authentication, turn off new user sign-ups. The app creates accounts itself, so nobody needs that route.

   Only if you want `EMAIL_SIGN_IN=on`: leave sign-ups on, and under Authentication > URL Configuration set the site URL to your `APP_URL` and add `<APP_URL>/auth/confirm` as a redirect URL. Under Authentication > Email Templates, change the Magic Link template so it shows the code, for example `Your BizMate code is {{ .Token }}`. Codes must be 6 digits long (Authentication > Providers > Email). Recovery depends on both. For offline work, `npx supabase start` gives you a local copy.
3. Set `APP_URL`, `CRON_SECRET` (`openssl rand -hex 32`), `LLM_PROVIDER` and `LLM_API_KEY`. When a model is overloaded or over its limit, the next one in line is used. Google's free tier allowed 20 requests a day on the best default model when we tested, about two jobs, so turn on billing if other people will use the app.
4. Run `npm run setup:stellar`. It opens testnet accounts, deploys the contracts and prints the lines to add to `.env.local`. If you already have a deployment, `npm run setup:stellar -- passkeys` adds only what passkeys need. Keep the admin and treasury keys it prints offline.
5. Get some test USDC. Go to [faucet.circle.com](https://faucet.circle.com), choose Stellar Testnet and send USDC to the float address the script printed. That powers the "Add 20.00 test USDC" button, 20 at a time, so top it up before a judging session. Without a float, customers can use the faucet themselves.
6. `npm run dev`, then open http://localhost:3000. Once it's set up, this is the only command you need.
7. To make yourself staff, sign up in the app, then run this in the SQL editor. Roles are `support`, `finance` and `admin`.
   ```sql
   select id, full_name, created_at from profiles order by created_at;
   insert into staff (user_id, role) values ('the id from your row', 'admin');
   ```
8. Choose what your agents can buy. In the staff area, open Money and tap "Add service". The page check is already filled in. A new copy starts with nothing approved, because a person should decide who the agents can pay. Jobs still finish without it, they just skip the page check. The live site already has this set up.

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

Before anyone used this with real money:

- The Smart Account Kit and both of our contracts would need an audit.
- The operator, arbiter and spender keys are all in the app's environment. The contract restricts each of them, but the arbiter key can decide disputes, so it should move to a separate signer.
- The sponsor account sends one transaction at a time, about one every five seconds. A busy site would need several.

Signing in and getting back in:

- If you lose every passkey, we can't let you back in, unless email is on and you've set a recovery email.
- If you turn email sign-in on, BizMate holds the balance for anyone who signs in that way, with the keys encrypted in the database. That's only acceptable because it's test USDC.
- With email on, whoever controls a customer's recovery email can get into the account if nobody notices for two days. The customer sees a notice in the app but doesn't get a message, because the app can't send email of its own.

What we plan to build if we win (none of this is in the app yet):

- A button for customers to take their money back when a deadline passes. The contract already allows it (`reclaim`), but for now staff have to refund it from the job page.
- Agents that read the files you upload. Today only staff see them.
- Hosting, so your website goes live instead of coming as files, then online shops and booking systems.
- More than one business per account.

Stellar also resets testnet from time to time. When that happens the links above will stop working, and you'll need to run `npm run setup:stellar` again.

## License

[MIT](LICENSE)
