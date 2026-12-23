-- The website files and the everything-in-one download unlock when a job is
-- paid out. Until then customers see the work in the app. src/lib/unlock.ts
-- holds the same rule for the app itself.
create function public.download_locked(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.deliverables d join public.jobs j on j.id = d.job_id
    where d.path = p_path and d.kind in ('website', 'archive') and j.status <> 'completed');
$$;
revoke all on function public.download_locked(text) from public, anon;
grant execute on function public.download_locked(text) to authenticated, service_role;

drop policy member_read on storage.objects;
create policy member_read on storage.objects for select to authenticated
  using (bucket_id = 'files' and public.is_member(((storage.foldername(name))[1])::uuid)
    and not public.download_locked(name));
