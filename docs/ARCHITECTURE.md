# Architecture

How the parts fit, and what each one is trusted with. For what BizMate is and how to run it, see the [README](../README.md).

```mermaid
flowchart LR
  C[Customer] -->|request, passkey approval| A[Next.js app]
  A --> P[(Postgres with row level security)]
  P --> W[Worker]
  W --> CO[Coordinator]
  CO --> R[Research analyst] --> S[Content strategist] --> G[Graphic designer] --> D[Web developer]
  D -->|spending request| K[Rules, then AI CFO, then budget lock]
  K -->|approved| B[Backend signer]
  B -->|spend, within limits| E{{Soroban escrow}}
  C -.->|passkey signature covers this exact call| E
  E -->|small payment| X[x402 service]
  E -->|after acceptance| T[Treasury]
  E -->|refund| C
```

One website job, from payment to settlement:

```mermaid
sequenceDiagram
  actor C as Customer
  participant B as BizMate
  participant E as Escrow contract
  participant X as x402 service
  B->>E: create_job (price, spending limits, deadline)
  C->>E: fund, signed with a passkey
  Note over B: Research, words, design, website
  B->>X: Price?
  X-->>B: 402, 0.05 test USDC
  Note over B: 11 rules, AI CFO, budget lock
  B->>E: spend 0.05
  E-->>B: Released, or refused by the contract
  B->>X: Pay over x402
  X-->>B: Report on the page
  B->>E: deliver, which closes the budget
  C->>E: accept, signed with a passkey
  E-->>B: What is left goes to the treasury
```

## The workforce

The customer deals with BizMate, never with an agent. The coordinator turns the request into a proposal and a set of steps that depend on each other. Each agent gets the results of the steps before it: the strategist writes from the research, the designer draws from it too, and the web developer builds from the words and the design.

- **State** lives in Postgres. `tasks` and `chain_transactions` are queues with leases, so work survives crashes and restarts.
- **The worker** (`/api/worker`) runs one turn per call and calls itself while there is more to do. An open job page nudges it, and a daily cron is the safety net.
- **Agents** (`src/server/agents`): the coordinator writes the proposal, sets up the steps and their order, plans change requests and hands over. The researcher uses OpenStreetMap, Wikipedia, the customer's own site and, optionally, web search. The writer, designer and web developer build on each other's output.
- **Nothing is marked done on the model's word.** Research may only cite sources that were really fetched. Drawings are sanitised and rendered. Websites are checked for missing files, dead links, invented contact details, labels and phone layout, and go back for repair until they pass.

## Money

Amounts are whole numbers of 0.0000001 USDC. Each payment goes through a queue row with a unique key, and the signed transaction is saved before it is sent. A crash resends the same transaction, never a new one. The ledger only changes after the network confirms.

An agent that wants to buy something passes four gates:

1. **Rules** in code (`src/server/finance/policy.ts`): 11 checks covering job, step, service, payee, token, price and budget.
2. **AI CFO** (`cfo.ts`): can approve or hold what the rules allow. It can't overrule them. If the model is down, requests up to 0.10 test USDC pass on the rules alone and larger ones are held.
3. **Database lock** (`approve_spend`): two requests can't both use the last of a budget.
4. **The contract**: enforces per-payment and per-job limits and an allow-list of payees.

Agents never see a key. Outside services are paid over [x402](https://www.x402.org), and a payment is only booked once that exact transfer is found on the network. Money released but not spent returns to the job.

## Signing in and approving

People sign up with a name and a passkey. There is no email, password, seed phrase or wallet to install. As it ships, a passkey is the only way in, so nothing here needs an email sender.

- **The passkey** is checked on the server (`src/server/passkeys`): our own web address, a face, finger or PIN check, and a challenge that works once, for five minutes, in the browser that asked for it. Only public keys are stored.
- **The account** is an OpenZeppelin smart account on Stellar, handled with Stellar's [Smart Account Kit](https://github.com/stellar/smart-account-kit). Its only signers are the customer's passkeys. The server works out its address itself, never takes one from the browser, and only marks it ready after reading back from the network that the passkey controls it.
- **The session** is a normal Supabase session, so row level security works as before. Ours adds limits: 14 days at most, 3 days idle, and sign-out from other devices. A token fetched straight from Supabase can't read anything for someone who has a passkey.
- **Money needs its own signature.** Being signed in only lets you look. Paying, accepting and reporting a problem each ask for the passkey again, and the signature covers that exact call, job and amount. The network refuses it for anything else. The escrow contract, spending rules and staff roles still apply on top.
- **Fees** are paid by a sponsor account that holds only XLM. It can't move customer money.
- **Losing a passkey.** People are asked to add a second one on another device. Someone who loses every passkey can't be let back in unless email is on.
- **Recovery by email** (`contracts/recovery`, off by default): a code sent to the recovery email lets someone make a new passkey, which the contract refuses for two days. Signing in with an existing passkey stops it, and so does a button shown on every page. The app's recovery key can announce a new passkey but can't shorten the wait.

`EMAIL_SIGN_IN=on` adds email and password sign-in, and recovery by email. It needs a real email sender. People who signed up with email and password keep that, their jobs and their balance. Without a passkey, money needs the password again. In settings they can add a passkey, move their balance over, and turn the password off.

If the four passkey variables are missing and email is off, sign-in pages say that accounts aren't available.

## Escrow contract (`contracts/escrow`)

| Who | Can |
| --- | --- |
| Customer | `fund`, `accept`, `dispute`, `reclaim` after the deadline |
| Operator (app) | `create_job`, `spend` within limits, `deliver`, `refund` |
| Arbiter (app, staff decisions) | `resolve` a dispute |
| Admin (offline key) | `set_role`, `set_payee`, `set_paused` |

Money can leave a job only to the treasury (after `accept` or `resolve`), back to the customer, or to an allowed payee within the limits. Only hashes, amounts, limits, dates and addresses go on-chain. Requests, documents, research and website files never do.

The payee list holds accounts, not shops. In this deployment it has one entry, the app's spending account, which then pays the seller over x402. So the contract limits how much agents can spend on a job and where it can go first. Which seller gets it is checked by the app's own rules, and the payment is only booked once that exact transfer is found on the network.

## Database (`supabase/migrations`)

`0001` tables, `0002` functions for anything that touches money or status, `0003` security. Customers can read their own business and nothing else. All writes go through the server. `0004` and `0005` add passkeys, sessions and recovery without changing existing rows. `0006` only changes the wording of job notes. `ledger_entries` and `audit_logs` are append-only. `wallet_keys` (AES-256-GCM encrypted) can't be read by customers.

## What keeps it on testnet

- The testnet passphrase is fixed in code and is part of every signature, so nothing signed here is valid on the public network.
- Network addresses in the settings must be testnet or local, and the issuer of real USDC is refused. A wrong value switches payments off. There is no fallback.
- The app asks the RPC server which network it is before it builds, simulates or sends anything.
- Agent payments accept only `stellar:testnet`. Explorer links are built in one place, for testnet (`src/lib/testnet.ts`).
- `tests/unit/testnet.test.ts` checks all of this.
