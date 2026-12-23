-- Passkey sign-in and passkey-protected accounts. Only adds to what is there:
-- existing people, balances, jobs and email sign-in keep working unchanged.

create type passkey_status as enum ('pending', 'active', 'waiting', 'removed');
create type recovery_status as enum ('waiting', 'done', 'cancelled');

-- Public halves only. The private half never leaves the person's device.
create table passkeys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  credential_id text not null unique check (length(credential_id) between 16 and 400),
  public_key text not null,               -- COSE, base64url
  counter bigint not null default 0,
  transports text[] not null default '{}',
  synced boolean not null default false,
  name text not null check (length(name) between 1 and 60),
  -- pending: made, not yet confirmed. waiting: made during a recovery.
  status passkey_status not null default 'pending',
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index on passkeys (user_id);

-- The person's own account on Stellar. Its only signers are their passkeys.
create table smart_accounts (
  user_id uuid primary key references auth.users,
  address text not null unique check (address ~ '^C[A-Z2-7]{55}$'),
  first_passkey uuid not null references passkeys,
  ready boolean not null default false,
  created_at timestamptz not null default now()
);

-- Kept apart from the sign-in email on purpose: owning this inbox starts a slow
-- recovery, it never signs anyone in.
create table recovery_emails (
  user_id uuid primary key references auth.users on delete cascade,
  email text not null unique check (email = lower(email)),
  verified_at timestamptz not null default now()
);

create table recoveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  passkey_id uuid not null references passkeys on delete cascade,
  status recovery_status not null default 'waiting',
  ready_at timestamptz not null,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index one_recovery_at_a_time on recoveries (user_id) where status = 'waiting';

-- Every passkey prompt answers one of these, once, from the same browser.
create table challenges (
  id uuid primary key default gen_random_uuid(),
  purpose text not null,
  challenge text not null,
  browser_hash text not null,
  user_id uuid references auth.users on delete cascade,
  session_id uuid,
  data jsonb not null default '{}',
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index on challenges (expires_at);

-- Our own limits on a sign-in, on top of Supabase's. id is Supabase's session id.
create table sessions (
  id uuid primary key,
  user_id uuid not null references auth.users on delete cascade,
  method text not null check (method in ('passkey', 'email')),
  passkey_id uuid references passkeys on delete set null,
  device text not null default '' check (length(device) <= 80),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  revoked_at timestamptz
);
create index on sessions (user_id);

-- Which account paid for a job. Empty means the business's older managed balance.
alter table jobs add column customer_address text;
alter table chain_transactions add column user_id uuid references auth.users;

-- Challenges ------------------------------------------------------------------

-- Hands a challenge over exactly once. A second try, another browser, another
-- purpose or a late answer all get nothing.
create function take_challenge(p_id uuid, p_purpose text, p_browser_hash text, p_session uuid default null)
returns setof public.challenges language sql set search_path = '' as $$
  update public.challenges set used_at = now()
  where id = p_id and purpose = p_purpose and browser_hash = p_browser_hash
    and session_id is not distinct from p_session and used_at is null and expires_at > now()
  returning *;
$$;

-- Accounts ---------------------------------------------------------------------

-- Links a passkey that has proved itself, and the account it controls, to a person.
create function link_first_passkey(p_user uuid, p jsonb, p_address text, p_source text) returns uuid
language plpgsql set search_path = '' as $$
declare v_key uuid; v_account public.smart_accounts;
begin
  perform pg_advisory_xact_lock(hashtext('passkeys:' || p_user));
  if exists (select 1 from public.smart_accounts where user_id = p_user) then
    raise exception 'this person already has an account';
  end if;
  insert into public.passkeys (user_id, credential_id, public_key, counter, transports, synced, name, status, last_used_at)
  values (p_user, p->>'credential_id', p->>'public_key', (p->>'counter')::bigint,
    array(select jsonb_array_elements_text(p->'transports')), (p->>'synced')::boolean, p->>'name', 'active', now())
  returning id into v_key;
  insert into public.smart_accounts (user_id, address, first_passkey) values (p_user, p_address, v_key);
  insert into public.chain_transactions (idempotency_key, kind, user_id, source, params)
  values ('account:' || p_user, 'create_account', p_user, p_source, jsonb_build_object('passkey', v_key));
  perform public.audit(p_user::text, 'passkey.added', null, null, jsonb_build_object('passkey', v_key, 'first', true));
  return v_key;
end $$;

-- Recovery -----------------------------------------------------------------------

create function start_recovery(p_user uuid, p jsonb, p_ready timestamptz, p_source text) returns uuid
language plpgsql set search_path = '' as $$
declare v_key uuid; v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('passkeys:' || p_user));
  if exists (select 1 from public.recoveries where user_id = p_user and status = 'waiting') then return null; end if;
  insert into public.passkeys (user_id, credential_id, public_key, counter, transports, synced, name, status)
  values (p_user, p->>'credential_id', p->>'public_key', (p->>'counter')::bigint,
    array(select jsonb_array_elements_text(p->'transports')), (p->>'synced')::boolean, p->>'name', 'waiting')
  returning id into v_key;
  insert into public.recoveries (user_id, passkey_id, ready_at) values (p_user, v_key, p_ready) returning id into v_id;
  insert into public.chain_transactions (idempotency_key, kind, user_id, source, params, depends_on)
  values ('recovery:' || v_id || ':announce', 'announce_recovery', p_user, p_source,
    jsonb_build_object('passkey', v_key, 'recovery', v_id),
    (select id from public.chain_transactions where idempotency_key = 'account:' || p_user));
  perform public.audit(p_user::text, 'recovery.started', null, null, jsonb_build_object('recovery', v_id, 'ready_at', p_ready));
  return v_id;
end $$;

create function cancel_recovery(p_user uuid, p_source text, p_why text) returns boolean
language plpgsql set search_path = '' as $$
declare r public.recoveries;
begin
  perform pg_advisory_xact_lock(hashtext('passkeys:' || p_user));
  select * into r from public.recoveries where user_id = p_user and status = 'waiting' for update;
  if r.id is null then return false; end if;
  -- Stop a last step that hasn't started. One already sent may have worked, so
  -- don't pretend otherwise: the new passkey will show up and can be removed.
  update public.chain_transactions set status = 'failed', error = 'Cancelled'
  where idempotency_key = 'recovery:' || r.id || ':finish' and status = 'queued' and (lease_until is null or lease_until < now());
  if exists (select 1 from public.chain_transactions
    where idempotency_key = 'recovery:' || r.id || ':finish' and status <> 'failed') then return false; end if;
  update public.recoveries set status = 'cancelled', ended_at = now() where id = r.id;
  update public.passkeys set status = 'removed' where id = r.passkey_id;
  -- An announcement that never went out needs no cancelling.
  update public.chain_transactions set status = 'failed', error = 'Cancelled'
  where idempotency_key = 'recovery:' || r.id || ':announce' and status = 'queued'
    and (lease_until is null or lease_until < now());
  if not found then
    insert into public.chain_transactions (idempotency_key, kind, user_id, source, depends_on)
    values ('recovery:' || r.id || ':cancel', 'cancel_recovery', p_user, p_source,
      (select id from public.chain_transactions where idempotency_key = 'recovery:' || r.id || ':announce' and status <> 'failed'))
    on conflict (idempotency_key) do nothing;
  end if;
  perform public.audit(p_user::text, 'recovery.cancelled', null, null, jsonb_build_object('recovery', r.id, 'why', p_why));
  return true;
end $$;

create function find_account_by_email(p_email text) returns table (user_id uuid, has_login boolean, checking boolean)
language sql stable security definer set search_path = '' as $$
  select r.user_id, false, false from public.recovery_emails r where r.email = lower(p_email)
  union all
  select u.id, true, coalesce(u.raw_app_meta_data->>'purpose' = 'email_check', false)
  from auth.users u where lower(u.email) = lower(p_email);
$$;

-- Sessions ------------------------------------------------------------------------

create function my_session_id() returns uuid language sql stable set search_path = '' as $$
  select nullif(auth.jwt()->>'session_id', '')::uuid;
$$;

-- True while this sign-in may be used. People with a passkey only get in through
-- BizMate's own sign-in; a token fetched straight from the auth server is no use.
create function session_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select s.revoked_at is null and s.expires_at > now() and s.last_seen_at > now() - interval '3 days'
      from public.sessions s where s.id = public.my_session_id() and s.user_id = auth.uid()),
    auth.uid() is not null and not exists (
      select 1 from public.passkeys p where p.user_id = auth.uid() and p.status = 'active'));
$$;

-- What each page asks first. Also notes that the person is still here.
create function check_session() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.session_ok() then return false; end if;
  update public.sessions set last_seen_at = now()
  where id = public.my_session_id() and last_seen_at < now() - interval '5 minutes';
  return true;
end $$;

create function revoke_sessions(p_user uuid, p_except uuid default null, p_passkey uuid default null) returns void
language sql set search_path = '' as $$
  update public.sessions set revoked_at = now()
  where user_id = p_user and revoked_at is null and id is distinct from p_except
    and (p_passkey is null or passkey_id = p_passkey);
$$;

-- Row-level security now also asks whether the sign-in is still good.
create or replace function is_member(p_business uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.business_members
    where business_id = p_business and user_id = (select auth.uid())) and (select public.session_ok());
$$;
drop policy own on profiles;
create policy own on profiles for select to authenticated using (id = (select auth.uid()) and (select session_ok()));
drop policy own_update on profiles;
create policy own_update on profiles for update to authenticated
  using (id = (select auth.uid()) and (select session_ok())) with check (id = (select auth.uid()));
drop policy own on business_members;
create policy own on business_members for select to authenticated
  using (user_id = (select auth.uid()) and (select session_ok()));

-- Payments: customers with a passkey account sign for themselves ----------------------

-- A failed attempt never moved money, so a new signature may take its place.
create function queue_signed(p_key text, p_kind public.tx_kind, p_job public.jobs, p_source text, p_params jsonb, p_amount bigint)
returns void language sql set search_path = '' as $$
  insert into public.chain_transactions as t (idempotency_key, kind, job_id, business_id, source, params, amount)
  values (p_key, p_kind, p_job.id, p_job.business_id, p_source, p_params, p_amount)
  on conflict (idempotency_key) do update set source = excluded.source, params = excluded.params, amount = excluded.amount,
    status = 'queued', tx_hash = null, signed_xdr = null, expires_at = null, error = null, attempts = 0, run_after = now()
  where t.status = 'failed';
$$;

drop function queue_accept(uuid, uuid, text);
create function queue_accept(p_job uuid, p_user uuid, p_source text, p_params jsonb default '{}') returns text
language plpgsql set search_path = '' as $$
declare v_left bigint; j public.jobs;
begin
  select * into j from public.jobs where id = p_job for update;
  if j.status = 'completed' then return 'ok'; end if;
  if j.status <> 'review' then return 'not_in_review'; end if;
  if exists (select 1 from public.chain_transactions where job_id = p_job
      and kind in ('dispute', 'refund') and status <> 'failed') then return 'not_in_review'; end if;
  if exists (select 1 from public.spend_requests where job_id = p_job and status in ('approved', 'released', 'returning'))
    then return 'spending_open'; end if;
  select coalesce(sum(amount), 0) into v_left from public.ledger_entries where job_id = p_job and account = 'escrow';
  perform public.queue_signed('job:' || p_job || ':accept', 'accept', j, p_source, p_params, v_left);
  perform public.audit(p_user::text, 'job.accepted', p_job, j.business_id);
  return 'ok';
end $$;

drop function open_dispute(uuid, uuid, text, text);
create function open_dispute(p_job uuid, p_user uuid, p_reason text, p_source text, p_params jsonb default '{}') returns text
language plpgsql set search_path = '' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = p_job for update;
  if j.status not in ('in_progress', 'review') then return 'closed'; end if;
  if exists (select 1 from public.chain_transactions where job_id = p_job
    and kind in ('accept', 'refund') and status <> 'failed') then return 'closed'; end if;
  insert into public.disputes (job_id, business_id, opened_by, reason)
  values (p_job, j.business_id, p_user, p_reason) on conflict (job_id) do nothing;
  perform public.queue_signed('job:' || p_job || ':dispute', 'dispute', j, p_source, p_params, 0);
  -- Stop work straight away.
  update public.tasks set status = 'cancelled' where job_id = p_job and status in ('waiting', 'ready');
  update public.jobs set status = 'disputed' where id = p_job;
  perform public.note(p_job, null, case when p_user is null
    then 'The review time ran out without an answer, so someone on our team will make a decision. Your money stays on hold until then.'
    else 'You reported a problem. Work is paused and your money stays on hold while we look into it.' end);
  perform public.audit(coalesce(p_user::text, 'system'), 'dispute.opened', p_job, j.business_id);
  return 'ok';
end $$;

-- Payment kinds keep the original function, word for word. Account kinds are new.
alter function confirm_chain_tx(uuid, bigint) rename to confirm_payment_tx;
create function confirm_chain_tx(p_id uuid, p_ledger bigint) returns boolean
language plpgsql set search_path = '' as $$
declare t public.chain_transactions; v_key uuid;
begin
  select * into t from public.chain_transactions where id = p_id for update;
  if t.kind::text not in ('create_account', 'add_passkey', 'remove_passkey', 'announce_recovery', 'cancel_recovery',
    'finish_recovery', 'move_balance') then return public.confirm_payment_tx(p_id, p_ledger); end if;
  if t.status = 'confirmed' then return false; end if;
  if t.tx_hash is null then raise exception 'cannot confirm a transaction without a hash'; end if;
  update public.chain_transactions set status = 'confirmed', ledger = p_ledger, confirmed_at = now(),
    lease_until = null, error = null where id = p_id;
  v_key := (t.params->>'passkey')::uuid;
  case t.kind::text
  when 'create_account' then update public.smart_accounts set ready = true where user_id = t.user_id;
  when 'add_passkey' then update public.passkeys set status = 'active' where id = v_key and status = 'pending';
  when 'remove_passkey' then
    update public.passkeys set status = 'removed' where id = v_key;
    perform public.revoke_sessions(t.user_id, null, v_key);
  when 'finish_recovery' then
    update public.recoveries set status = 'done', ended_at = now() where id = (t.params->>'recovery')::uuid and status = 'waiting';
    update public.passkeys set status = 'active' where id = v_key;
    -- Whoever was signed in before has to sign in again.
    perform public.revoke_sessions(t.user_id);
  else null; -- announce_recovery, cancel_recovery, move_balance change nothing here
  end case;
  perform public.audit('system', 'account.' || t.kind || '.confirmed', null, t.business_id,
    jsonb_build_object('tx', t.id, 'hash', t.tx_hash, 'user', t.user_id));
  return true;
end $$;

-- Housekeeping ---------------------------------------------------------------------

create function tidy_sign_in() returns void language sql security definer set search_path = '' as $$
  delete from public.challenges where expires_at < now() - interval '1 day';
  delete from public.sessions where expires_at < now() - interval '30 days';
  -- Throwaway records made only to send a code to an address, never a customer.
  delete from auth.users u where u.raw_app_meta_data->>'purpose' = 'email_check' and u.created_at < now() - interval '1 day'
    and not exists (select 1 from public.business_members m where m.user_id = u.id);
$$;

-- Access ------------------------------------------------------------------------------

do $$ declare t text; begin
  foreach t in array array['passkeys', 'smart_accounts', 'recovery_emails', 'recoveries', 'challenges', 'sessions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
grant execute on function is_member(uuid), session_ok(), check_session() to authenticated;
