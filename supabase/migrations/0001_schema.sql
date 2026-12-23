-- BizMate core schema.
-- Money is stored as bigint in USDC units with 7 decimals (1 USDC = 10,000,000),
-- the same precision the token uses on Stellar.

create type job_status as enum (
  'planning', 'proposed', 'declined', 'awaiting_payment', 'in_progress',
  'review', 'disputed', 'completed', 'refunded', 'cancelled'
);
create type agent_kind as enum (
  'coordinator', 'research_analyst', 'content_strategist', 'graphic_designer', 'web_developer'
);
create type task_status as enum ('waiting', 'ready', 'running', 'done', 'failed', 'cancelled');
create type task_kind as enum ('plan', 'work', 'revise', 'handover');
create type spend_status as enum (
  'requested', 'denied', 'needs_review', 'approved', 'released', 'paid', 'returning', 'returned'
);
create type tx_kind as enum (
  'create_job', 'fund', 'spend', 'service_payment', 'return_payment',
  'deliver', 'accept', 'dispute', 'resolve', 'refund', 'top_up'
);
create type tx_status as enum ('queued', 'submitted', 'confirmed', 'failed');
create type staff_role as enum ('support', 'finance', 'admin');

-- People and businesses ---------------------------------------------------

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text not null default '' check (length(full_name) <= 120),
  created_at timestamptz not null default now()
);

-- Separate from profiles so nobody can ever promote themselves by editing a profile.
create table staff (
  user_id uuid primary key references auth.users on delete cascade,
  role staff_role not null,
  created_at timestamptz not null default now()
);

create table businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  industry text not null default '' check (length(industry) <= 120),
  description text not null default '' check (length(description) <= 2000),
  location text not null default '' check (length(location) <= 160),
  website text not null default '' check (length(website) <= 300),
  customers text not null default '' check (length(customers) <= 600),
  contact_email text not null default '' check (length(contact_email) <= 200),
  contact_phone text not null default '' check (length(contact_phone) <= 60),
  created_by uuid not null references auth.users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table business_members (
  business_id uuid not null references businesses on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (business_id, user_id)
);
create index on business_members (user_id);

-- The business's test-money balance account.
create table wallets (
  business_id uuid primary key references businesses,
  address text not null unique,
  ready boolean not null default false,
  created_at timestamptz not null default now()
);
-- Encrypted signing keys. Never readable by any signed-in user.
create table wallet_keys (
  business_id uuid primary key references businesses,
  ciphertext text not null,
  created_at timestamptz not null default now()
);

-- Work ----------------------------------------------------------------------

create table jobs (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity (start with 1001) unique,
  business_id uuid not null references businesses,
  created_by uuid not null references auth.users,
  title text not null check (length(title) between 1 and 160),
  request text not null check (length(request) between 10 and 6000),
  services text[] not null default '{}',
  status job_status not null default 'planning',
  price bigint not null default 0 check (price >= 0),
  spend_limit bigint not null default 0 check (spend_limit >= 0),
  payment_limit bigint not null default 0 check (payment_limit >= 0),
  revision int not null default 0,
  needs_help boolean not null default false,
  funded_at timestamptz,
  delivered_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (spend_limit <= price and payment_limit <= spend_limit)
);
create index on jobs (business_id, created_at desc);
create index on jobs (status);

create table job_files (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references jobs,
  business_id uuid not null references businesses,
  name text not null check (length(name) <= 200),
  path text not null unique,
  mime text not null,
  size int not null check (size > 0),
  created_at timestamptz not null default now()
);
create index on job_files (job_id);

create table proposals (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null unique references jobs,
  business_id uuid not null references businesses,
  summary text not null,
  deliverables jsonb not null,
  assumptions jsonb not null default '[]',
  line_items jsonb not null,
  price bigint not null check (price > 0),
  accepted_at timestamptz,
  accepted_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references jobs,
  business_id uuid not null references businesses,
  agent agent_kind not null,
  kind task_kind not null default 'work',
  title text not null,
  brief text not null default '',
  position int not null default 0,
  revision int not null default 0,
  depends_on uuid[] not null default '{}',
  status task_status not null default 'waiting',
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  -- internal
  output jsonb,
  error text,
  attempts int not null default 0,
  worker text,
  lease_until timestamptz,
  run_after timestamptz not null default now()
);
create index on tasks (job_id, position);
create index tasks_claim on tasks (run_after) where status in ('ready', 'running');

-- What the customer reads as progress. Only written when something really happened.
create table activity (
  id bigint generated always as identity primary key,
  job_id uuid not null references jobs,
  business_id uuid not null references businesses,
  agent agent_kind,
  message text not null,
  created_at timestamptz not null default now()
);
create index on activity (job_id, id desc);

create table deliverables (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references jobs,
  business_id uuid not null references businesses,
  task_id uuid not null references tasks,
  agent agent_kind not null,
  kind text not null check (kind in ('website', 'document', 'image', 'archive')),
  title text not null,
  file_name text not null,
  path text not null unique,
  mime text not null,
  size int not null,
  sha256 text not null,
  revision int not null default 0,
  created_at timestamptz not null default now()
);
create index on deliverables (job_id, created_at);

create table change_requests (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references jobs,
  business_id uuid not null references businesses,
  requested_by uuid not null references auth.users,
  note text not null check (length(note) between 5 and 3000),
  created_at timestamptz not null default now()
);

create table disputes (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null unique references jobs,
  business_id uuid not null references businesses,
  opened_by uuid references auth.users,
  reason text not null check (length(reason) between 5 and 3000),
  refund_amount bigint check (refund_amount >= 0),
  decision_note text,
  decided_by uuid references auth.users,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

-- One row per model call. Internal.
create table agent_runs (
  id bigint generated always as identity primary key,
  job_id uuid not null references jobs,
  task_id uuid references tasks,
  agent text not null,
  step text not null,
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  duration_ms int not null default 0,
  error text,
  created_at timestamptz not null default now()
);
create index on agent_runs (job_id);
create index on agent_runs (created_at desc);

-- Money -----------------------------------------------------------------------

-- Outside services agents may ask to buy from, over x402.
create table vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  capability text not null check (capability in ('page_check')),
  url text not null unique,
  pay_to text not null,
  max_price bigint not null check (max_price > 0),
  agents agent_kind[] not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table spend_requests (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  job_id uuid not null references jobs,
  task_id uuid not null references tasks,
  agent agent_kind not null,
  vendor_id uuid not null references vendors,
  pay_to text not null,
  amount bigint not null check (amount > 0),
  purpose text not null,
  status spend_status not null default 'requested',
  checks jsonb not null default '[]',
  cfo_reason text,
  decided_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on spend_requests (job_id);

-- Every on-chain action goes through this queue. The idempotency key makes a
-- repeated request land on the same row; the signed transaction is stored
-- before it is sent, so a crash can only ever re-send the same transaction.
create table chain_transactions (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  kind tx_kind not null,
  job_id uuid references jobs,
  business_id uuid references businesses,
  spend_request_id uuid references spend_requests,
  source text not null,
  params jsonb not null default '{}',
  amount bigint not null default 0 check (amount >= 0),
  depends_on uuid references chain_transactions,
  status tx_status not null default 'queued',
  tx_hash text unique,
  signed_xdr text,
  expires_at timestamptz,
  ledger bigint,
  error text,
  attempts int not null default 0,
  worker text,
  lease_until timestamptz,
  run_after timestamptz not null default now(),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);
create index on chain_transactions (job_id);
create index on chain_transactions (business_id, created_at desc);
create index chain_tx_claim on chain_transactions (run_after) where status in ('queued', 'submitted');

-- Append-only, double-entry. Entries for one transaction always sum to zero.
create table ledger_entries (
  id bigint generated always as identity primary key,
  tx_id uuid not null references chain_transactions,
  job_id uuid references jobs,
  business_id uuid references businesses,
  account text not null check (account in (
    'customer', 'escrow', 'agent_spending', 'vendor', 'treasury', 'test_float'
  )),
  amount bigint not null check (amount <> 0),
  tx_hash text not null,
  created_at timestamptz not null default now(),
  unique (tx_id, account)
);
create index on ledger_entries (job_id);

create table audit_logs (
  id bigint generated always as identity primary key,
  actor text not null,
  action text not null,
  job_id uuid,
  business_id uuid,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on audit_logs (created_at desc);
create index on audit_logs (job_id);

create table rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  hits int not null default 1
);

-- Append-only enforcement -------------------------------------------------------

create function forbid_change() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% is append-only', tg_table_name;
end $$;

create trigger ledger_append_only before update or delete on ledger_entries
  for each row execute function forbid_change();
create trigger ledger_no_truncate before truncate on ledger_entries
  for each statement execute function forbid_change();
create trigger audit_append_only before update or delete on audit_logs
  for each row execute function forbid_change();
create trigger audit_no_truncate before truncate on audit_logs
  for each statement execute function forbid_change();

create function check_ledger_balanced() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select sum(amount) from public.ledger_entries where tx_id = new.tx_id) <> 0 then
    raise exception 'ledger entries for % do not balance', new.tx_id;
  end if;
  return null;
end $$;
create constraint trigger ledger_balanced after insert on ledger_entries
  deferrable initially deferred for each row execute function check_ledger_balanced();

create function touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;
create trigger t before update on businesses for each row execute function touch_updated_at();
create trigger t before update on jobs for each row execute function touch_updated_at();
create trigger t before update on spend_requests for each row execute function touch_updated_at();

create function on_user_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function on_user_created();
