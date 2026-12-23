# BizMate

A services company for small businesses, run by software. A customer describes what they need, gets a fixed-price proposal, pays into escrow, follows the work on one page, and releases the money when they are happy. Research, writing, design and websites are produced by AI agents behind the scenes. The customer only ever deals with BizMate.

**This build uses test money only.** Payments are USDC on Stellar testnet. The code refuses to run against any other Stellar network.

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
2. **AI CFO** (`cfo.ts`): can approve or hold what the rules allow. It can't overrule them. If the model is down, requests up to $0.10 pass on the rules alone and larger ones are held.
3. **Database lock** (`approve_spend`): two requests can't both use the last of a budget.
4. **The contract**: enforces per-payment and per-job limits and an allow-list of payees.

Agents never see a key. Outside services are paid over [x402](https://www.x402.org), and a payment is only booked once that exact transfer is found on the network. Money released but not spent returns to the job.

### Escrow contract (`contracts/escrow`)

| Who | Can |
| --- | --- |
| Customer | `fund`, `accept`, `dispute`, `reclaim` after the deadline |
| Operator (app) | `create_job`, `spend` within limits, `deliver`, `refund` |
| Arbiter (app, staff decisions) | `resolve` a dispute |
| Admin (offline key) | `set_role`, `set_payee`, `set_paused` |

Money can leave a job only to the treasury (after `accept` or `resolve`), back to the customer, or to an allowed payee within the limits. Only hashes, amounts and addresses go on-chain.

### Database (`supabase/migrations`)

`0001` tables, `0002` functions for anything that touches money or status, `0003` security. Customers can read their own business and nothing else. All writes go through the server. `ledger_entries` and `audit_logs` are append-only. `wallet_keys` (AES-256-GCM encrypted) can't be read by customers.

## Set up

You need Node 22+, a Supabase project (free plan) and an AI model key. Google AI Studio and Groq have free tiers.

1. `npm install && cp .env.example .env.local`
2. **Supabase.** Create a project and copy its URL and keys into `.env.local`. Apply the migrations with `npx supabase link` and `npx supabase db push`, or paste the three files into the SQL editor in order. Under Authentication > URL Configuration set the site URL to your `APP_URL` and add `<APP_URL>/auth/confirm` as a redirect URL. For offline work, `npx supabase start` gives you a local copy.
3. **App and model.** Set `APP_URL`, `CRON_SECRET` (`openssl rand -hex 32`), `LLM_PROVIDER` and `LLM_API_KEY`.
4. **Stellar.** `npm run setup:stellar` opens testnet accounts, deploys the contract and prints the lines to add. Keep the admin and treasury keys it prints offline.
5. **Test money.** Go to [faucet.circle.com](https://faucet.circle.com), choose Stellar Testnet and send USDC to the float address the script printed. That powers the "Add test money" button. Without a float, customers can use the faucet themselves.
6. `npm run dev`
7. **Staff.** Sign up in the app, then run this in the SQL editor. Roles are `support`, `finance` and `admin`.
   ```sql
   insert into staff (user_id, role) select id, 'admin' from auth.users where email = 'you@example.com';
   ```
8. **Outside services.** In the staff area, open Money and add the page check service. The form is filled in for you. Until then agents can't buy anything, and jobs work without it.

## Deploy to Vercel

1. Import the repository. The framework is detected and no build settings are needed.
2. Add everything from `.env.local` as environment variables, with `APP_URL` set to the production address (`https://…`).
3. Update the site URL and redirect URL in Supabase. Keep email confirmation on, and connect your own SMTP server, because Supabase's built-in sender is limited to a few emails an hour.
4. Turn Fluid compute on (the default) so functions can run for up to 300 seconds.
5. Deployment Protection must not cover the production address, because the worker calls the app at `APP_URL`.
6. If you added a page check service locally, add it again with the production address.

`vercel.json` holds a daily cron, the most the Hobby plan allows. On Pro, change it to every few minutes. Vercel sends `CRON_SECRET` by itself. Vercel's Hobby plan is for non-commercial use, so a real business needs Pro.

## Tests

| Command | Covers | Needs |
| --- | --- | --- |
| `npm run test:contract` | The escrow contract | Rust |
| `npm test` | Money maths, spending rules, checks on agent output | Nothing |
| `npm run test:integration` | Data isolation, duplicate payments, budgets, crash recovery, disputes | Local Supabase and Stellar |
| `npm run test:e2e` | The whole customer journey in a browser | Same, plus `npm run build` |

Also `npm run typecheck` and `npm run lint`.

For the local network: `docker run --rm -p 8000:8000 -e NETWORK_PASSPHRASE="Test SDF Network ; September 2015" stellar/quickstart --local`. Point `STELLAR_RPC_URL` at `http://localhost:8000/rpc`, `STELLAR_HORIZON_URL` at `http://localhost:8000` and `STELLAR_FRIENDBOT_URL` at `http://localhost:8000/friendbot`. Create a key pair to stand in for the USDC issuer and set `LOCAL_ISSUER_SECRET` and `USDC_ISSUER` to its two halves. With those variables exported, run:

```
npx tsx tests/support/local-usdc.ts deploy
npm run setup:stellar
npx tsx tests/support/local-usdc.ts pay <float address> 100000
```

The browser tests use a scripted stand-in for the AI model (`tests/support/llm-fixture.ts`) so they give the same result every time. Set `LLM_PROVIDER=openai-compatible`, `LLM_BASE_URL=http://localhost:4010/v1`, `LLM_MODEL=test-fixture` and any `LLM_API_KEY`. The app itself never uses it.

To rebuild the contract: `stellar contract build` in `contracts/` (stellar-cli 30 or newer).

## Testnet deployment

The full customer journey was run against public Stellar testnet with Circle's testnet USDC. That test contract is `CBLEC6HQ4HZGFHRSHZNS4BE7JHG7SLVDFU233KF2M7EV2NV6KBXJNUTQ`. Its keys are not in this repository, so run `npm run setup:stellar` to deploy your own.

## Limits

- Customer wallets are held by BizMate, with keys encrypted in the database. That is fine for test money. Real money needs a proper custody provider or customer-held wallets, plus a contract audit.
- The operator, arbiter and spender keys sit in the app's environment. The contract limits what they can do, but the arbiter key can decide disputes, so move it to a separate signer before using real money.
- If a deadline passes, the contract lets the customer take their money back (`reclaim`), but there is no button for it yet. Staff can refund from the job page.
- Uploaded files are kept for staff. Agents don't read them.
- Websites are delivered as files. Hosting, online shops and booking systems are out of scope.
- One business per account.
