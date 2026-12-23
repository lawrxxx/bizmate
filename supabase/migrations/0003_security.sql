-- Signed-in customers can read their own business's records and nothing else.
-- Every write goes through the backend, which checks the user first. The two
-- exceptions are a person's own name and their business details.

create function is_member(p_business uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.business_members
    where business_id = p_business and user_id = (select auth.uid()));
$$;

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant usage on all sequences in schema public to service_role;

-- History cannot be rewritten, even by the backend.
revoke update, delete, truncate on ledger_entries, audit_logs from service_role;

-- No function is callable from the browser except the membership check RLS needs.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
grant execute on function is_member(uuid) to authenticated;

grant select on profiles, businesses, business_members, wallets, jobs, job_files, proposals,
  activity, deliverables, change_requests, disputes, ledger_entries to authenticated;
grant update (full_name) on profiles to authenticated;
grant update (name, industry, description, location, website, customers, contact_email, contact_phone)
  on businesses to authenticated;
-- Internal columns (errors, raw output, signed transactions) stay internal.
grant select (id, job_id, business_id, agent, kind, title, position, revision, depends_on, status,
  started_at, finished_at, created_at) on tasks to authenticated;
grant select (id, kind, job_id, business_id, amount, status, tx_hash, created_at, confirmed_at)
  on chain_transactions to authenticated;

create policy own on profiles for select to authenticated using (id = (select auth.uid()));
create policy own_update on profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy own on business_members for select to authenticated using (user_id = (select auth.uid()));
create policy member on businesses for select to authenticated using (is_member(id));
create policy member_update on businesses for update to authenticated using (is_member(id)) with check (is_member(id));

do $$ declare t text; begin
  foreach t in array array['wallets','jobs','job_files','proposals','tasks','activity','deliverables',
    'change_requests','disputes','chain_transactions','ledger_entries'] loop
    execute format('create policy member on public.%I for select to authenticated using (public.is_member(business_id))', t);
  end loop;
end $$;

-- Files live in one private bucket under <business>/<job>/. Only the backend writes.
insert into storage.buckets (id, name, public, file_size_limit)
values ('files', 'files', false, 20971520) on conflict (id) do nothing;

create policy member_read on storage.objects for select to authenticated
  using (bucket_id = 'files' and public.is_member(((storage.foldername(name))[1])::uuid));
