-- Remove VIDEO STUDIO AI application-imposed daily generation caps.
-- Cloudflare Workers AI and Speechify enforce their own free-plan allocations.
-- This function now records usage without imposing an app-level daily ceiling.
create or replace function public.reserve_vsa_ai_quota(p_kind text)
returns integer
language plpgsql
security definer
set search_path = public
as $vsa$
declare
  reserved_count integer;
begin
  if auth.uid() is null then
    raise exception 'authenticated_user_required' using errcode = '42501';
  end if;

  if p_kind = 'image' then
    insert into public.vsa_ai_daily_usage(user_id, usage_date, image_count)
    values (auth.uid(), (now() at time zone 'utc')::date, 1)
    on conflict (user_id, usage_date) do update
      set image_count = vsa_ai_daily_usage.image_count + 1
    returning image_count into reserved_count;
  elsif p_kind = 'speech' then
    insert into public.vsa_ai_daily_usage(user_id, usage_date, speech_count)
    values (auth.uid(), (now() at time zone 'utc')::date, 1)
    on conflict (user_id, usage_date) do update
      set speech_count = vsa_ai_daily_usage.speech_count + 1
    returning speech_count into reserved_count;
  else
    raise exception 'invalid_quota_kind' using errcode = '22023';
  end if;

  return coalesce(reserved_count, 0);
end;
$vsa$;

revoke all on function public.reserve_vsa_ai_quota(text) from public, anon;
grant execute on function public.reserve_vsa_ai_quota(text) to authenticated;
