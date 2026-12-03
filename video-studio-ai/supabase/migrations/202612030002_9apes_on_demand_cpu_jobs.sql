-- Secure short-lived Supabase sessions for one-shot 9apes CPU jobs.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists private.vsa_cpu_job_sessions (
  job_id uuid primary key references public.video_jobs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  access_token text not null,
  refresh_token text not null,
  expires_at bigint not null default 0,
  created_at timestamptz not null default now()
);
alter table private.vsa_cpu_job_sessions enable row level security;
revoke all on private.vsa_cpu_job_sessions from public, anon, authenticated;
grant select, insert, update, delete on private.vsa_cpu_job_sessions to service_role;

create or replace function public.save_vsa_cpu_job_session(
  p_job_id uuid, p_access_token text, p_refresh_token text, p_expires_at bigint default 0
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare owner_id uuid;
begin
  if auth.uid() is null then
    raise exception 'authenticated_user_required' using errcode = '42501';
  end if;
  if coalesce(length(p_access_token),0) < 40 or coalesce(length(p_refresh_token),0) < 20 then
    raise exception 'invalid_session_tokens' using errcode = '22023';
  end if;
  select user_id into owner_id from public.video_jobs where id=p_job_id and status='queued' for update;
  if owner_id is null or owner_id <> auth.uid() then
    raise exception 'video_job_not_owned_or_not_queued' using errcode = '42501';
  end if;
  insert into private.vsa_cpu_job_sessions(job_id,user_id,access_token,refresh_token,expires_at)
  values(p_job_id,owner_id,p_access_token,p_refresh_token,coalesce(p_expires_at,0))
  on conflict(job_id) do update set
    user_id=excluded.user_id, access_token=excluded.access_token,
    refresh_token=excluded.refresh_token, expires_at=excluded.expires_at, created_at=now();
  return true;
end;
$$;
revoke all on function public.save_vsa_cpu_job_session(uuid,text,text,bigint) from public, anon;
grant execute on function public.save_vsa_cpu_job_session(uuid,text,text,bigint) to authenticated;

create or replace function public.get_vsa_cpu_job_session(p_job_id uuid)
returns table(user_id uuid, access_token text, refresh_token text, expires_at bigint)
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  return query
  select s.user_id,s.access_token,s.refresh_token,s.expires_at
  from private.vsa_cpu_job_sessions s where s.job_id=p_job_id;
end;
$$;
revoke all on function public.get_vsa_cpu_job_session(uuid) from public, anon, authenticated;
grant execute on function public.get_vsa_cpu_job_session(uuid) to service_role;

create or replace function public.clear_vsa_cpu_job_session(p_job_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  delete from private.vsa_cpu_job_sessions where job_id=p_job_id;
  return true;
end;
$$;
revoke all on function public.clear_vsa_cpu_job_session(uuid) from public, anon, authenticated;
grant execute on function public.clear_vsa_cpu_job_session(uuid) to service_role;

-- Conservative monthly reservation: cap this app at 2,400 of the 3,000
-- 9apes free runner minutes. Each 2-vCPU job reserves 120 runner-minutes for its 60-minute timeout.
create table if not exists private.vsa_9apes_usage_reservations (
  job_id uuid primary key references public.video_jobs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  month_start date not null,
  reserved_minutes integer not null check (reserved_minutes between 0 and 120),
  created_at timestamptz not null default now()
);
alter table private.vsa_9apes_usage_reservations enable row level security;
revoke all on private.vsa_9apes_usage_reservations from public, anon, authenticated;
grant select, insert, update, delete on private.vsa_9apes_usage_reservations to service_role;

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
  monthly_app_cap constant integer := 2400;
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

create or replace function public.release_vsa_9apes_runner_minutes(p_job_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
begin
  if auth.uid() is null then
    raise exception 'authenticated_user_required' using errcode = '42501';
  end if;
  update private.vsa_9apes_usage_reservations r
     set reserved_minutes=0
   where r.job_id=p_job_id
     and r.user_id=auth.uid()
     and exists(select 1 from public.video_jobs j where j.id=r.job_id and j.user_id=auth.uid());
  return found;
end;
$$;
revoke all on function public.release_vsa_9apes_runner_minutes(uuid) from public, anon;
grant execute on function public.release_vsa_9apes_runner_minutes(uuid) to authenticated;

-- The renderer uploads with the verified owner's short-lived session, not the
-- service key. Restrict that capability to MP4 objects under the owner's folder.
drop policy if exists "Users can upload their own rendered videos" on storage.objects;
create policy "Users can upload their own rendered videos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'video-renders'
    and split_part(name, '/', 1) = auth.uid()::text
    and lower(name) like '%.mp4'
  );

create or replace function public.fail_vsa_9apes_cpu_job(p_job_id uuid, p_message text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then
    raise exception 'authenticated_user_required' using errcode = '42501';
  end if;
  update public.video_jobs
     set status='failed',
         error_message=left(coalesce(nullif(trim(p_message),''),'El runner 9apes no pudo iniciar.'),700),
         updated_at=now()
   where id=p_job_id and user_id=auth.uid() and status='queued';
  return found;
end;
$$;
revoke all on function public.fail_vsa_9apes_cpu_job(uuid,text) from public, anon;
grant execute on function public.fail_vsa_9apes_cpu_job(uuid,text) to authenticated;
