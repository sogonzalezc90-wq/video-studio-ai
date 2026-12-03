-- Align the application reservation ceiling with the user's approved 2,900-minute
-- monthly stop point, leaving 100 minutes below the 3,000-minute free allowance.
-- The 120-minute per-job reservation remains a conservative upper bound.
create or replace function public.reserve_vsa_9apes_runner_minutes(p_job_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  owner_id uuid;
  month_value date := date_trunc('month', now())::date;
  used_minutes integer;
  per_job_minutes constant integer := 120;
  monthly_app_cap constant integer := 2900;
begin
  if auth.uid() is null then
    raise exception 'authenticated_user_required' using errcode = '42501';
  end if;
  select user_id into owner_id from public.video_jobs
   where id=p_job_id and status='queued' for update;
  if owner_id is null or owner_id <> auth.uid() then
    raise exception 'video_job_not_owned_or_not_queued' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('vsa-9apes-budget-' || month_value::text)::bigint);
  select coalesce(sum(reserved_minutes),0) into used_minutes
    from private.vsa_9apes_usage_reservations where month_start=month_value;
  if used_minutes + per_job_minutes > monthly_app_cap then
    return false;
  end if;
  insert into private.vsa_9apes_usage_reservations(job_id,user_id,month_start,reserved_minutes)
  values(p_job_id,owner_id,month_value,per_job_minutes)
  on conflict(job_id) do nothing;
  return found;
end;
$$;
revoke all on function public.reserve_vsa_9apes_runner_minutes(uuid) from public, anon;
grant execute on function public.reserve_vsa_9apes_runner_minutes(uuid) to authenticated;
