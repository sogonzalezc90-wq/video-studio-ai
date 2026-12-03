-- Accept any non-empty Supabase refresh token. Supabase owns token validity;
-- imposing an arbitrary 20-character minimum rejects otherwise valid sessions.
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
  if coalesce(length(btrim(p_access_token)),0) < 40
     or coalesce(length(btrim(p_refresh_token)),0) = 0 then
    raise exception 'invalid_session_tokens' using errcode = '22023';
  end if;
  select user_id into owner_id
    from public.video_jobs
   where id=p_job_id and status='queued'
   for update;
  if owner_id is null or owner_id <> auth.uid() then
    raise exception 'video_job_not_owned_or_not_queued' using errcode = '42501';
  end if;
  insert into private.vsa_cpu_job_sessions(job_id,user_id,access_token,refresh_token,expires_at)
  values(p_job_id,owner_id,p_access_token,p_refresh_token,coalesce(p_expires_at,0))
  on conflict(job_id) do update set
    user_id=excluded.user_id,
    access_token=excluded.access_token,
    refresh_token=excluded.refresh_token,
    expires_at=excluded.expires_at,
    created_at=now();
  return true;
end;
$$;
revoke all on function public.save_vsa_cpu_job_session(uuid,text,text,bigint) from public, anon;
grant execute on function public.save_vsa_cpu_job_session(uuid,text,text,bigint) to authenticated;
notify pgrst, 'reload schema';
