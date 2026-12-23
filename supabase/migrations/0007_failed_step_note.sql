-- Customers can retry a failed step themselves, so the note on the job says so
-- instead of promising that someone has been told.
create or replace function fail_task(p_task uuid, p_worker text, p_error text, p_retry boolean) returns boolean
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
    perform public.note(t.job_id, null, 'One step didn''t work after several tries. You can try it again.');
  end if;
  perform public.audit('system', 'task.error', t.job_id, t.business_id,
    jsonb_build_object('task', p_task, 'attempt', t.attempts, 'error', left(p_error, 500)));
  return true;
end $$;
