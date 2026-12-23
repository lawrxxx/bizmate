# BizMate

A working hackathon prototype that shows how AI agents can coordinate business work and handle money within limits set on Stellar. Someone describes a job, agents plan it and do it, payment waits in a Soroban escrow, and it is released when the work is accepted.

BizMate is not operating as a business. **Everything on-chain happens on Stellar testnet**, with test USDC that has no value. The code refuses to run against any other Stellar network.

## Try the demo

`/demo` in the app explains each step, says which parts are switched on for that copy, and lists a recorded run whose transactions you can look up. You need a browser that supports passkeys.

1. **Create a demo account.** Any name. Your passkey becomes the only signer on a new Stellar smart account.
2. **Use the sample business.** Alder Bakery is made up. Each visitor gets a separate account and sees nobody else's data.
3. **Send the sample job** and accept the proposal.
4. **Add 20 test USDC** with the button, then **approve 15** with your passkey to fund the escrow.
5. **Watch the job page.** It shows each agent's step, every transaction in its real state, what the escrow contract says right now, and each spending request with the rules and the AI CFO's decision.
6. **Check the website, then accept it** with your passkey. The contract settles.

What is what:

| | |
| --- | --- |
| Real | Passkeys, smart accounts, escrow, spending rules, agents, files |
| Real, on testnet | Every payment. A transaction is only called confirmed after the network confirms it. Until then it shows as waiting or pending |
| Sample | Alder Bakery, the sample job and the prices |
| By hand | Disputes. Staff decide them in the staff area |

### What keeps it on testnet

- The testnet passphrase is fixed in code and is part of every signature, so nothing signed here is valid on the public network.
- Network addresses in the settings must be testnet or local, and the issuer of real USDC is refused. A wrong value switches payments off. There is no fallback.
- The app asks the RPC server which network it is before it builds, simulates or sends anything.
- Agent payments accept only `stellar:testnet`. Explorer links are built in one place, for testnet (`src/lib/testnet.ts`).
- `tests/unit/testnet.test.ts` checks all of this.

## How it works

```
Customer ── Next.js app ── Postgres (Supabase) ── worker ── agents ── files (Supabase Storage)
                               │                    │
                               │                    ├── AI model (Gemini, Groq, Claude or any OpenAI-compatible API)
                               │                    └── payment driver ── escrow contract (Soroban) ── USDC
                               └── row level security on every table
```

- **State** lives in Postgres. `tasks` and `chain_transactions` are queues with leases, so work survives crashes and restarts.
- **The worker** (`/api/worker`) runs one turn per call and calls itself while there is more to do. An open job page nudges it, and a daily cron is the safety net.
- **Agents** (`src/server/agents`): the coordinator writes the proposal, sets up the steps and their order, plans change requests and hands over. The researcher uses OpenStreetMap, Wikipedia, the customer's own site and, optionally, web search. The writer, designer and web developer build on each other's output.
- **Nothing is marked done on the model's word.** Research may only cite sources that were really fetched. Drawings are sanitised and rendered. Websites are checked for missing files, dead links, invented contact details, labels and phone layout, and go back for repair until they pass.

### Money

Amounts are whole numbers of 0.0000001 USDC. Each payment goes through a queue row with a unique key, and the signed transaction is saved before it is sent. A crash resends the same transaction, never a new one. The ledger only changes after the network confirms.

An agent that wants to buy something passes four gates:

1. **Rules** in code (`src/server/finance/policy.ts`): 11 checks covering job, step, service, payee, token, price and budget.
2. **AI CFO** (`cfo.ts`): can approve or hold what the rules allow. It can't overrule them. If the model is down, requests up to 0.10 test USDC pass on the rules alone and larger ones are held.
3. **Database lock** (`approve_spend`): two requests can't both use the last of a budget.
4. **The contract**: enforces per-payment and per-job limits and an allow-list of payees.

Agents never see a key. Outside services are paid over [x402](https://www.x402.org), and a payment is only booked once that exact transfer is found on the network. Money released but not spent returns to the job.

### Signing in and approving

People sign up with a name and a passkey. There is no email, password, seed phrase or wallet to install. As it ships, a passkey is the only way in, so nothing here needs an email sender.

- **The passkey** is checked on the server (`src/server/passkeys`): our own web address, a face, finger or PIN check, and a challenge that works once, for five minutes, in the browser that asked for it. Only public keys are stored.
- **The account** is an OpenZeppelin smart account on Stellar, handled with Stellar's [Smart Account Kit](https://github.com/stellar/smart-account-kit). Its only signers are the customer's passkeys. The server works out its address itself, never takes one from the browser, and only marks it ready after reading back from the network that the passkey controls it.
- **The session** is a normal Supabase session, so row level security works as before. Ours adds limits: 14 days at most, 3 days idle, and sign-out from other devices. A token fetched straight from Supabase can't read anything for someone who has a passkey.
- **Money needs its own signature.** Being signed in only lets you look. Paying, accepting and reporting a problem each ask for the passkey again, and the signature covers that exact call, job and amount. The network refuses it for anything else. The escrow contract, spending rules and staff roles still apply on top.
- **Fees** are paid by a sponsor account that holds only XLM. It can't move customer money.
- **Losing a passkey.** People are asked to add a second one on another device. Someone who loses every passkey can't be let back in unless email is on.
- **Recovery by email** (`contracts/recovery`, off by default): a code sent to the recovery email lets someone make a new passkey, which the contract refuses for two days. Signing in with an existing passkey stops it, and so does a button shown on every page. The app's recovery key can announce a new passkey but can't shorten the wait.

`EMAIL_SIGN_IN=on` adds email and password sign-in, and recovery by email. It needs a real email sender. People who signed up with email and password keep that, their jobs and their balance. Without a passkey, money needs the password again. In settings they can add a passkey, move their balance over, and turn the password off.

If the four passkey variables are missing and email is off, sign-in pages say so and point to `/demo`.

### Escrow contract (`contracts/escrow`)

| Who | Can |
| --- | --- |
| Customer | `fund`, `accept`, `dispute`, `reclaim` after the deadline |
| Operator (app) | `create_job`, `spend` within limits, `deliver`, `refund` |
| Arbiter (app, staff decisions) | `resolve` a dispute |
| Admin (offline key) | `set_role`, `set_payee`, `set_paused` |

Money can leave a job only to the treasury (after `accept` or `resolve`), back to the customer, or to an allowed payee within the limits. Only hashes, amounts and addresses go on-chain.

### Database (`supabase/migrations`)

`0001` tables, `0002` functions for anything that touches money or status, `0003` security. Customers can read their own business and nothing else. All writes go through the server. `0004` and `0005` add passkeys, sessions and recovery without changing existing rows. `0006` only changes the wording of job notes. `ledger_entries` and `audit_logs` are append-only. `wallet_keys` (AES-256-GCM encrypted) can't be read by customers.

## Set up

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

## Testnet deployment

The full customer journey was run against public Stellar testnet with Circle's testnet USDC. That test contract is `CBLEC6HQ4HZGFHRSHZNS4BE7JHG7SLVDFU233KF2M7EV2NV6KBXJNUTQ`. Its keys are not in this repository, so run `npm run setup:stellar` to deploy your own.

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
- Stellar resets testnet from time to time. After a reset, run `npm run setup:stellar` again and re-record the run in `src/lib/recorded-run.ts`.
