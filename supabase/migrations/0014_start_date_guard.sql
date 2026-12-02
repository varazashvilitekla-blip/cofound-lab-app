-- 0014: guard against mistyped start years and repair the one affected project.
set check_function_bodies = off;

-- Repair: dates typed with a 5-digit year (20026 instead of 2026).
update public.sprints
  set start_date = start_date - interval '18000 years',
      end_date = end_date - interval '18000 years',
      stress_date = case when stress_date > date '2100-01-01' then stress_date - interval '18000 years' else stress_date end
  where start_date > date '2100-01-01';
update public.room_invites
  set start_date = start_date - interval '18000 years'
  where start_date > date '2100-01-01';

create or replace function public.room_invite_create(
  p_match uuid,
  p_area text default null,
  p_days integer default 7,
  p_start date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  m public.matches;
  other uuid;
  inv public.room_invites;
  v_start date;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into m from public.matches where id = p_match;
  if not found then raise exception 'match_not_found'; end if;
  if me <> m.user_a and me <> m.user_b then raise exception 'not_a_member'; end if;
  if m.status <> 'active' then raise exception 'match_not_active'; end if;
  other := case when me = m.user_a then m.user_b else m.user_a end;
  if public.blocks_between(me, other) then raise exception 'blocked'; end if;
  if exists (select 1 from public.sprints s where s.match_id = p_match and s.status <> 'closed') then
    raise exception 'room_exists';
  end if;
  if exists (
    select 1 from public.room_invites i
    where i.match_id = p_match and i.status = 'pending' and i.created_at > now() - interval '48 hours'
  ) then
    raise exception 'invite_pending';
  end if;
  if p_days not in (7, 10, 14) then raise exception 'invalid_days'; end if;

  v_start := coalesce(p_start, (timezone('Asia/Tbilisi', now()))::date + 1);
  if v_start < (timezone('Asia/Tbilisi', now()))::date then raise exception 'start_in_past'; end if;
  -- A mistyped year (e.g. 20026) made every planning day invalid; allow up to 90 days ahead.
  if v_start > (timezone('Asia/Tbilisi', now()))::date + 90 then raise exception 'start_too_far'; end if;

  insert into public.room_invites (id, match_id, from_user, to_user, area, days, start_date)
  values (
    gen_random_uuid(), p_match, me, other,
    nullif(trim(coalesce(p_area, '')), ''), p_days, v_start
  )
  returning * into inv;

  perform public.notify_user(other, 'room_invite', jsonb_build_object(
    'invite_id', inv.id, 'match_id', p_match, 'days', p_days,
    'area', inv.area, 'start_date', inv.start_date
  ));

  return jsonb_build_object(
    'id', inv.id, 'status', inv.status, 'days', inv.days,
    'area', inv.area, 'start_date', inv.start_date, 'to_user', inv.to_user
  );
end;
$$;


select name, status, start_date::text, end_date::text, stress_date::text from public.sprints order by created_at desc limit 3;
