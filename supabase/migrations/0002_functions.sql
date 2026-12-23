-- State changes that must be atomic. Only the backend (service_role) may call these.

create function audit(p_actor text, p_action text, p_job uuid, p_business uuid, p_detail jsonb default '{}')
returns void language sql set search_path = '' as $$
  insert into public.audit_logs (actor, action, job_id, business_id, detail)
  values (p_actor, p_action, p_job, p_business, coalesce(p_detail, '{}'));
$$;

create function note(p_job uuid, p_agent public.agent_kind, p_message text)
returns void language sql set search_path = '' as $$
  insert into public.activity (job_id, business_id, agent, message)
  select id, business_id, p_agent, p_message from public.jobs where id = p_job;
$$;

create function create_business(p_user uuid, p jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  -- One business per account for now. The lock stops a double-click making two.
  perform pg_advisory_xact_lock(hashtext('business:' || p_user));
  select business_id into v_id from public.business_members where user_id = p_user limit 1;
  if v_id is not null then return v_id; end if;
  insert into public.businesses
    (name, industry, description, location, website, customers, contact_email, contact_phone, created_by)
  values (p->>'name', coalesce(p->>'industry',''), coalesce(p->>'description',''),
    coalesce(p->>'location',''), coalesce(p->>'website',''), coalesce(p->>'customers',''),
    coalesce(p->>'contact_email',''), coalesce(p->>'contact_phone',''), p_user)
  returning id into v_id;
  insert into public.business_members (business_id, user_id) values (v_id, p_user);
  perform public.audit(p_user::text, 'business.created', null, v_id);
  return v_id;
end $$;

create function submit_job(p_id uuid, p_user uuid, p_business uuid, p_title text, p_request text, p_services text[])
returns uuid language plpgsql set search_path = '' as $$
begin
  insert into public.jobs (id, business_id, created_by, title, request, services)
  values (p_id, p_business, p_user, p_title, p_request, p_services)
  on conflict (id) do nothing;
  if not found then return p_id; end if;
  insert into public.tasks (job_id, business_id, agent, kind, title, status)
  values (p_id, p_business, 'coordinator', 'plan', 'Prepare your proposal', 'ready');
  perform public.note(p_id, 'coordinator', 'We have your request and are preparing a proposal.');
  perform public.audit(p_user::text, 'job.submitted', p_id, p_business);
  return p_id;
end $$;

-- Task queue ----------------------------------------------------------------------

create function claim_task(p_worker text, p_lease_seconds int, p_job uuid default null)
returns setof public.tasks language plpgsql set search_path = '' as $$
begin
  return query
  update public.tasks t set
    status = 'running', worker = p_worker, attempts = t.attempts + 1,
    lease_until = now() + make_interval(secs => p_lease_seconds),
    started_at = coalesce(t.started_at, now()), error = null
  where t.id = (
    select q.id from public.tasks q
    where (p_job is null or q.job_id = p_job)
      and q.run_after <= now()
      and (q.status = 'ready' or (q.status = 'running' and q.lease_until < now()))
      and q.attempts < 4
    order by q.created_at, q.position
    limit 1 for update skip locked)
  returning t.*;
end $$;

-- Tasks whose worker died on the last allowed attempt would otherwise sit forever.
create function fail_exhausted_tasks() returns int language plpgsql set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in update public.tasks set status = 'failed', error = coalesce(error, 'worker stopped responding')
    where status = 'running' and lease_until < now() and attempts >= 4 returning job_id, id
  loop
    n := n + 1;
    update public.jobs set needs_help = true where id = r.job_id;
    perform public.audit('system', 'task.failed', r.job_id, null, jsonb_build_object('task', r.id));
  end loop;
  return n;
end $$;

-- Releases any task whose dependencies are all finished.
create function release_ready_tasks(p_job uuid) returns void language sql set search_path = '' as $$
  update public.tasks t set status = 'ready', run_after = now()
  where t.job_id = p_job and t.status = 'waiting'
    and exists (select 1 from public.jobs j where j.id = p_job and j.status = 'in_progress')
    and not exists (
      select 1 from unnest(t.depends_on) d
      left join public.tasks x on x.id = d
      where x.status is distinct from 'done');
$$;

create function complete_task(p_task uuid, p_worker text, p_output jsonb) returns boolean
language plpgsql set search_path = '' as $$
declare v_job uuid;
begin
  update public.tasks set status = 'done', output = p_output, finished_at = now(), lease_until = null
  where id = p_task and worker = p_worker and status = 'running'
  returning job_id into v_job;
  if v_job is null then return false; end if;
  perform 1 from public.jobs where id = v_job for update;
  perform public.release_ready_tasks(v_job);
  return true;
end $$;

create function fail_task(p_task uuid, p_worker text, p_error text, p_retry boolean) returns boolean
language plpgsql set search_path = '' as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task and worker = p_worker and status = 'running' for update;
  if not found then return false; end if;
  if p_retry and t.attempts < 4 then
    update public.tasks set status = 'ready', error = left(p_error, 2000), lease_until = null,
      run_after = now() + make_interval(secs => 15 * power(3, t.attempts - 1)::int) where id = p_task;
  else
    update public.tasks set status = 'failed', error = left(p_error, 2000), lease_until = null where id = p_task;
    update public.jobs set needs_help = true where id = t.job_id;
    perform public.note(t.job_id, null, 'We hit a problem on one step. Our team has been told and will sort it out.');
  end if;
  perform public.audit('system', 'task.error', t.job_id, t.business_id,
    jsonb_build_object('task', p_task, 'attempt', t.attempts, 'error', left(p_error, 500)));
  return true;
end $$;

create function retry_task(p_task uuid, p_actor text) returns boolean language plpgsql set search_path = '' as $$
declare v_job uuid;
begin
  update public.tasks set status = 'ready', attempts = 0, run_after = now()
  where id = p_task and status = 'failed' returning job_id into v_job;
  if v_job is null then return false; end if;
  update public.jobs set needs_help = exists (
    select 1 from public.tasks where job_id = v_job and status = 'failed') where id = v_job;
  perform public.audit(p_actor, 'task.retried', v_job, null, jsonb_build_object('task', p_task));
  return true;
end $$;

-- Proposal --------------------------------------------------------------------------

-- p_tasks: [{id, agent, kind, title, brief, position, depends_on:[uuid]}]
create function save_proposal(
  p_job uuid, p_title text, p_services text[], p_summary text, p_deliverables jsonb, p_assumptions jsonb,
  p_line_items jsonb, p_price bigint, p_spend_limit bigint, p_payment_limit bigint, p_tasks jsonb
) returns boolean language plpgsql set search_path = '' as $$
declare v_business uuid;
begin
  if p_price <> (select coalesce(sum((i->>'amount')::bigint), 0) from jsonb_array_elements(p_line_items) i) then
    raise exception 'line items do not add up to the price';
  end if;
  update public.jobs set status = 'proposed', title = p_title, services = p_services, price = p_price,
    spend_limit = p_spend_limit, payment_limit = p_payment_limit
  where id = p_job and status = 'planning' returning business_id into v_business;
  if v_business is null then return false; end if;
  insert into public.proposals (job_id, business_id, summary, deliverables, assumptions, line_items, price)
  values (p_job, v_business, p_summary, p_deliverables, p_assumptions, p_line_items, p_price);
  insert into public.tasks (id, job_id, business_id, agent, kind, title, brief, position, depends_on)
  select (t->>'id')::uuid, p_job, v_business, (t->>'agent')::public.agent_kind,
    (t->>'kind')::public.task_kind, t->>'title', coalesce(t->>'brief',''), (t->>'position')::int,
    array(select jsonb_array_elements_text(t->'depends_on'))::uuid[]
  from jsonb_array_elements(p_tasks) t;
  perform public.note(p_job, 'coordinator', 'Your proposal is ready to read.');
  perform public.audit('coordinator', 'proposal.created', p_job, v_business, jsonb_build_object('price', p_price));
  return true;
end $$;

create function answer_proposal(p_job uuid, p_user uuid, p_accept boolean) returns boolean
language plpgsql set search_path = '' as $$
declare v_business uuid;
begin
  update public.jobs set status = case when p_accept then 'awaiting_payment' else 'declined' end::public.job_status,
    closed_at = case when p_accept then null else now() end
  where id = p_job and status = 'proposed' returning business_id into v_business;
  if v_business is null then return false; end if;
  if p_accept then
    update public.proposals set accepted_at = now(), accepted_by = p_user where job_id = p_job;
  else
    update public.tasks set status = 'cancelled' where job_id = p_job and status = 'waiting';
  end if;
  perform public.audit(p_user::text, case when p_accept then 'proposal.accepted' else 'proposal.declined' end,
    p_job, v_business);
  return true;
end $$;

-- Changes during review. New tasks run through the same queue.
create function request_changes(p_job uuid, p_user uuid, p_note text, p_max int) returns text
language plpgsql set search_path = '' as $$
declare j public.jobs; v_prev uuid;
begin
  select * into j from public.jobs where id = p_job for update;
  if j.status <> 'review' then return 'not_in_review'; end if;
  if j.revision >= p_max then return 'limit'; end if;
  -- An acceptance or dispute already on its way to the chain wins.
  if exists (select 1 from public.chain_transactions where job_id = p_job
    and kind in ('accept', 'dispute', 'refund') and status <> 'failed') then return 'not_in_review'; end if;
  insert into public.change_requests (job_id, business_id, requested_by, note)
  values (p_job, j.business_id, p_user, p_note);
  update public.jobs set status = 'in_progress', revision = j.revision + 1 where id = p_job;
  insert into public.tasks (job_id, business_id, agent, kind, title, brief, position, revision, status)
  values (p_job, j.business_id, 'coordinator', 'revise', 'Plan your changes', p_note,
    (select coalesce(max(position), 0) + 1 from public.tasks where job_id = p_job), j.revision + 1, 'ready');
  perform public.note(p_job, 'coordinator', 'We have your change request and are working out what to update.');
  perform public.audit(p_user::text, 'changes.requested', p_job, j.business_id);
  return 'ok';
end $$;

create function add_tasks(p_job uuid, p_revision int, p_tasks jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  insert into public.tasks (id, job_id, business_id, agent, kind, title, brief, position, revision, depends_on)
  select (t->>'id')::uuid, p_job, j.business_id, (t->>'agent')::public.agent_kind,
    (t->>'kind')::public.task_kind, t->>'title', coalesce(t->>'brief',''),
    (select max(position) from public.tasks where job_id = p_job) + (t->>'position')::int, p_revision,
    array(select jsonb_array_elements_text(t->'depends_on'))::uuid[]
  from jsonb_array_elements(p_tasks) t join public.jobs j on j.id = p_job
  -- A retried planning step must not add the same revision twice.
  where not exists (select 1 from public.tasks x where x.job_id = p_job and x.revision = p_revision and x.kind <> 'revise');
end $$;

-- After a revision the money is already marked delivered on chain.
create function reopen_review(p_job uuid) returns void language sql set search_path = '' as $$
  update public.jobs set status = 'review' where id = p_job and status = 'in_progress' and delivered_at is not null;
$$;

create function open_dispute(p_job uuid, p_user uuid, p_reason text, p_source text) returns text
language plpgsql set search_path = '' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = p_job for update;
  if j.status not in ('in_progress', 'review') then return 'closed'; end if;
  if exists (select 1 from public.chain_transactions where job_id = p_job
    and kind in ('accept', 'refund') and status <> 'failed') then return 'closed'; end if;
  insert into public.disputes (job_id, business_id, opened_by, reason)
  values (p_job, j.business_id, p_user, p_reason) on conflict (job_id) do nothing;
  insert into public.chain_transactions (idempotency_key, kind, job_id, business_id, source, params)
  values ('job:' || p_job || ':dispute', 'dispute', p_job, j.business_id, p_source, '{}')
  on conflict (idempotency_key) do nothing;
  -- Stop work straight away.
  update public.tasks set status = 'cancelled' where job_id = p_job and status in ('waiting', 'ready');
  update public.jobs set status = 'disputed' where id = p_job;
  perform public.note(p_job, null, case when p_user is null
    then 'The review time ran out without an answer, so someone on our team will make a decision. Your money stays on hold until then.'
    else 'You reported a problem. Work is paused and your money stays on hold while we look into it.' end);
  perform public.audit(coalesce(p_user::text, 'system'), 'dispute.opened', p_job, j.business_id);
  return 'ok';
end $$;

create function decide_dispute(p_job uuid, p_staff uuid, p_refund bigint, p_note text, p_source text) returns text
language plpgsql set search_path = '' as $$
declare v_left bigint; j public.jobs;
begin
  select * into j from public.jobs where id = p_job for update;
  if j.status <> 'disputed' then return 'not_disputed'; end if;
  select coalesce(sum(amount), 0) into v_left from public.ledger_entries where job_id = p_job and account = 'escrow';
  if p_refund < 0 or p_refund > v_left then return 'bad_amount'; end if;
  update public.disputes set refund_amount = p_refund, decision_note = p_note, decided_by = p_staff, decided_at = now()
  where job_id = p_job and decided_at is null;
  if not found then return 'already_decided'; end if;
  insert into public.chain_transactions (idempotency_key, kind, job_id, business_id, source, params, amount, depends_on)
  values ('job:' || p_job || ':resolve', 'resolve', p_job, j.business_id, p_source,
    jsonb_build_object('to_customer', p_refund::text), v_left,
    (select id from public.chain_transactions where idempotency_key = 'job:' || p_job || ':dispute'));
  perform public.audit(p_staff::text, 'dispute.decided', p_job, j.business_id,
    jsonb_build_object('refund', p_refund, 'held', v_left));
  return 'ok';
end $$;

-- Spending -------------------------------------------------------------------------

-- Last word on the budget before the contract. Holds the job row so two agents
-- asking at once cannot both fit into the same remaining money.
create function approve_spend(p_request uuid, p_by text, p_reason text, p_source text, p_to text) returns text
language plpgsql set search_path = '' as $$
declare r public.spend_requests; j public.jobs; v_used bigint;
begin
  select * into r from public.spend_requests where id = p_request;
  select * into j from public.jobs where id = r.job_id for update;
  select * into r from public.spend_requests where id = p_request for update;
  if r.status not in ('requested', 'needs_review') then return r.status::text; end if;
  if j.status <> 'in_progress' or j.funded_at is null or j.delivered_at is not null then return 'job_closed'; end if;
  select coalesce(sum(amount), 0) into v_used from public.spend_requests
  where job_id = j.id and status in ('approved', 'released', 'paid', 'returning');
  if r.amount > j.payment_limit or v_used + r.amount > j.spend_limit then
    update public.spend_requests set status = 'denied', decided_by = 'budget',
      cfo_reason = 'Over the budget for this job' where id = p_request;
    return 'over_budget';
  end if;
  update public.spend_requests set status = 'approved', decided_by = p_by, cfo_reason = p_reason where id = p_request;
  insert into public.chain_transactions
    (idempotency_key, kind, job_id, business_id, spend_request_id, source, params, amount)
  values ('spend:' || r.id || ':release', 'spend', j.id, j.business_id, r.id, p_source,
    jsonb_build_object('to', p_to), r.amount);
  perform public.audit(p_by, 'spend.approved', j.id, j.business_id,
    jsonb_build_object('request', r.id, 'amount', r.amount, 'reason', p_reason));
  return 'approved';
end $$;

-- Chain transactions ------------------------------------------------------------------

create function claim_chain_tx(p_worker text, p_lease_seconds int, p_id uuid default null)
returns setof public.chain_transactions language plpgsql set search_path = '' as $$
begin
  -- One transaction at a time per signing account, so sequence numbers never clash.
  perform pg_advisory_xact_lock(hashtext('claim_chain_tx'));
  return query
  update public.chain_transactions t set worker = p_worker,
    lease_until = now() + make_interval(secs => p_lease_seconds)
  where t.id = (
    select q.id from public.chain_transactions q
    left join public.chain_transactions d on d.id = q.depends_on
    where (p_id is null or q.id = p_id)
      and q.kind <> 'service_payment'
      and q.status in ('queued', 'submitted') and q.run_after <= now()
      and (q.lease_until is null or q.lease_until < now())
      and (q.depends_on is null or d.status = 'confirmed')
      and not exists (select 1 from public.chain_transactions o
        where o.source = q.source and o.id <> q.id and o.lease_until > now())
    order by q.created_at limit 1)
  returning t.*;
end $$;

create function post_ledger(p_tx public.chain_transactions, p_account text, p_amount bigint) returns void
language sql set search_path = '' as $$
  insert into public.ledger_entries (tx_id, job_id, business_id, account, amount, tx_hash)
  select p_tx.id, p_tx.job_id, p_tx.business_id, p_account, p_amount, p_tx.tx_hash where p_amount <> 0;
$$;

-- Called once the network has confirmed a transaction. Records the money and moves
-- the job forward in one step. Safe to call again.
create function confirm_chain_tx(p_id uuid, p_ledger bigint) returns boolean
language plpgsql set search_path = '' as $$
declare t public.chain_transactions; v_back bigint;
begin
  select * into t from public.chain_transactions where id = p_id for update;
  if t.status = 'confirmed' then return false; end if;
  if t.tx_hash is null then raise exception 'cannot confirm a transaction without a hash'; end if;
  update public.chain_transactions set status = 'confirmed', ledger = p_ledger, confirmed_at = now(),
    lease_until = null, error = null where id = p_id;

  case t.kind
  when 'top_up' then
    perform public.post_ledger(t, 'test_float', -t.amount);
    perform public.post_ledger(t, 'customer', t.amount);
  when 'create_job' then null;
  when 'fund' then
    perform public.post_ledger(t, 'customer', -t.amount);
    perform public.post_ledger(t, 'escrow', t.amount);
    update public.jobs set status = 'in_progress', funded_at = now()
      where id = t.job_id and status = 'awaiting_payment';
    perform public.release_ready_tasks(t.job_id);
    perform public.note(t.job_id, 'coordinator', 'Payment received and held safely. Work has started.');
  when 'spend' then
    perform public.post_ledger(t, 'escrow', -t.amount);
    perform public.post_ledger(t, 'agent_spending', t.amount);
    update public.spend_requests set status = 'released' where id = t.spend_request_id and status = 'approved';
  when 'service_payment' then
    perform public.post_ledger(t, 'agent_spending', -t.amount);
    perform public.post_ledger(t, 'vendor', t.amount);
    update public.spend_requests set status = 'paid' where id = t.spend_request_id;
  when 'return_payment' then
    perform public.post_ledger(t, 'agent_spending', -t.amount);
    perform public.post_ledger(t, 'escrow', t.amount);
    update public.spend_requests set status = 'returned' where id = t.spend_request_id;
  when 'deliver' then
    update public.jobs set status = 'review', delivered_at = now()
      where id = t.job_id and status = 'in_progress';
    perform public.note(t.job_id, 'coordinator', 'Everything is ready for you to review.');
  when 'dispute' then
    update public.jobs set status = 'disputed' where id = t.job_id;
  when 'accept' then
    v_back := 0;
    perform public.post_ledger(t, 'escrow', -t.amount);
    perform public.post_ledger(t, 'treasury', t.amount);
    update public.jobs set status = 'completed', closed_at = now() where id = t.job_id;
    perform public.note(t.job_id, 'coordinator', 'You accepted the work. This job is complete.');
  when 'resolve', 'refund' then
    v_back := case when t.kind = 'refund' then t.amount else (t.params->>'to_customer')::bigint end;
    perform public.post_ledger(t, 'escrow', -t.amount);
    perform public.post_ledger(t, 'customer', v_back);
    perform public.post_ledger(t, 'treasury', t.amount - v_back);
    update public.jobs set status = case when v_back = t.amount then 'refunded' else 'completed' end::public.job_status,
      closed_at = now(), needs_help = false where id = t.job_id;
    update public.tasks set status = 'cancelled' where job_id = t.job_id and status in ('waiting', 'ready', 'failed');
    perform public.note(t.job_id, null, case when v_back = t.amount then 'Your money has been returned.'
      when v_back > 0 then 'A decision was made and part of your money has been returned.'
      else 'A decision was made and this job is closed.' end);
  end case;

  perform public.audit('system', 'payment.' || t.kind || '.confirmed', t.job_id, t.business_id,
    jsonb_build_object('tx', t.id, 'hash', t.tx_hash, 'amount', t.amount, 'ledger', p_ledger));
  return true;
end $$;

-- Refund the whole remaining balance. BizMate can always give money back.
create function queue_refund(p_job uuid, p_actor text, p_source text) returns text
language plpgsql set search_path = '' as $$
declare v_left bigint; j public.jobs;
begin
  select * into j from public.jobs where id = p_job for update;
  if j.status not in ('in_progress', 'review', 'disputed') then return 'closed'; end if;
  if exists (select 1 from public.chain_transactions where job_id = p_job
      and kind in ('accept', 'resolve', 'refund') and status <> 'failed') then return 'closed'; end if;
  -- Money out with a service must land or come back first, or the totals would be wrong.
  if exists (select 1 from public.spend_requests where job_id = p_job and status in ('approved', 'released', 'returning'))
    then return 'spending_open'; end if;
  select coalesce(sum(amount), 0) into v_left from public.ledger_entries where job_id = p_job and account = 'escrow';
  update public.tasks set status = 'cancelled' where job_id = p_job and status in ('waiting', 'ready');
  insert into public.chain_transactions (idempotency_key, kind, job_id, business_id, source, amount)
  values ('job:' || p_job || ':refund', 'refund', p_job, j.business_id, p_source, v_left)
  on conflict (idempotency_key) do nothing;
  perform public.audit(p_actor, 'refund.requested', p_job, j.business_id, jsonb_build_object('amount', v_left));
  return 'ok';
end $$;

create function queue_accept(p_job uuid, p_user uuid, p_source text) returns text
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
  insert into public.chain_transactions (idempotency_key, kind, job_id, business_id, source, amount)
  values ('job:' || p_job || ':accept', 'accept', p_job, j.business_id, p_source, v_left)
  on conflict (idempotency_key) do nothing;
  perform public.audit(p_user::text, 'job.accepted', p_job, j.business_id);
  return 'ok';
end $$;

create function hit_rate_limit(p_key text, p_max int, p_window_seconds int) returns boolean
language plpgsql set search_path = '' as $$
declare v_hits int;
begin
  insert into public.rate_limits as r (key) values (p_key)
  on conflict (key) do update set
    hits = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits into v_hits;
  return v_hits <= p_max;
end $$;
