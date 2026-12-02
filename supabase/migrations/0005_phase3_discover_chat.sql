-- 0005 — Phase 3: discover deck, swipe/match, matches list, safety actions.
--
-- Everything the client needs is a single RPC so the browser never has to read
-- another user's row directly, never sees another user's email and never has to
-- be trusted with match creation. Self-contained and safe to re-run; depends on
-- 0002 (tables) and 0004 (profiles bootstrap).

set check_function_bodies = off;

begin;

/* ------------------------------- indexes -------------------------------- */

create index if not exists swipes_swiper_created_idx
  on public.swipes (swiper, created_at desc);
create index if not exists swipes_target_idx
  on public.swipes (target);
create index if not exists messages_match_created_idx
  on public.messages (match_id, created_at);
create index if not exists matches_user_a_idx on public.matches (user_a);
create index if not exists matches_user_b_idx on public.matches (user_b);
create index if not exists blocks_pair_idx on public.blocks (blocker, blocked);

/* ----------------------------- discover deck ---------------------------- */

-- Returns jsonb rows (not `setof profiles`) so `email` and `is_admin` never
-- reach the browser. Ordering: role overlap with "looking for", then shared
-- interests, then newest. Callers page with p_limit/p_offset.
create or replace function public.discover_deck(
  p_filters jsonb default '{}'::jsonb,
  p_limit integer default 20,
  p_offset integer default 0
)
returns setof jsonb
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select id, looking_for, interests
    from public.profiles
    where id = auth.uid()
  ),
  candidates as (
    select
      p,
      (
        select count(*)
        from unnest(coalesce(me.looking_for, '{}'::text[])) as lf
        where lf = p.role
      ) as role_hits,
      (
        select count(*)
        from unnest(coalesce(me.interests, '{}'::text[])) as i
        where i = any (coalesce(p.interests, '{}'::text[]))
      ) as interest_hits
    from public.profiles p
    cross join me
    where auth.uid() is not null
      and p.id <> me.id
      and p.is_complete
      and not p.is_hidden
      and not p.is_paused
      and not public.blocks_between(me.id, p.id)
      and not exists (
        select 1 from public.swipes s where s.swiper = me.id and s.target = p.id
      )
      and (
        coalesce(p_filters -> 'roles', '[]'::jsonb) = '[]'::jsonb
        or p.role = any (array(select jsonb_array_elements_text(p_filters -> 'roles')))
      )
      and (
        coalesce(p_filters -> 'skills', '[]'::jsonb) = '[]'::jsonb
        or coalesce(p.skills, '{}'::text[]) && array(
          select jsonb_array_elements_text(p_filters -> 'skills')
        )
      )
      and (
        coalesce(p_filters ->> 'city', '') = ''
        or coalesce((p_filters ->> 'remote')::boolean, false)
        or p.city ilike '%' || (p_filters ->> 'city') || '%'
      )
      and (
        coalesce(p_filters -> 'hours', '[]'::jsonb) = '[]'::jsonb
        or p.hours = any (array(select jsonb_array_elements_text(p_filters -> 'hours')))
      )
      and (
        coalesce(p_filters ->> 'goal', '') = ''
        or p.goal = p_filters ->> 'goal'
      )
  )
  select to_jsonb(candidates.p) - 'email' - 'is_admin'
  from candidates
  order by candidates.role_hits desc, candidates.interest_hits desc, candidates.p.created_at desc
  limit greatest(1, least(50, coalesce(p_limit, 20)))
  offset greatest(0, coalesce(p_offset, 0));
$$;

revoke all on function public.discover_deck(jsonb, integer, integer) from public;
grant execute on function public.discover_deck(jsonb, integer, integer) to authenticated;

/* --------------------------- swipe and match ---------------------------- */

-- Records the swipe and, on a mutual like/super, creates the match (ordered
-- pair, so the unique constraint cannot be raced) plus a notification per side.
create or replace function public.swipe_profile(
  p_target uuid,
  p_action text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  reciprocal boolean;
  existing public.matches;
  created public.matches;
  low uuid;
  high uuid;
begin
  if me is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_action not in ('like', 'pass', 'super') then
    raise exception 'invalid_action';
  end if;
  if p_target = me then
    raise exception 'self_swipe';
  end if;
  if public.blocks_between(me, p_target) then
    raise exception 'blocked';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_target and p.is_complete) then
    raise exception 'profile_not_found';
  end if;

  insert into public.swipes (id, swiper, target, action, note)
  values (gen_random_uuid(), me, p_target, p_action, nullif(p_note, ''))
  on conflict (swiper, target) do update
    set action = excluded.action,
        note = excluded.note,
        created_at = now();

  if p_action = 'pass' then
    return jsonb_build_object('matched', false);
  end if;

  select exists (
    select 1 from public.swipes s
    where s.swiper = p_target
      and s.target = me
      and s.action in ('like', 'super')
  ) into reciprocal;

  if not reciprocal then
    return jsonb_build_object('matched', false);
  end if;

  low := least(me, p_target);
  high := greatest(me, p_target);

  select * into existing from public.matches where user_a = low and user_b = high;

  if existing.id is null then
    insert into public.matches (id, user_a, user_b)
    values (gen_random_uuid(), low, high)
    returning * into created;

    insert into public.notifications (id, user_id, type, payload)
    values
      (gen_random_uuid(), p_target, 'match',
       jsonb_build_object('match_id', created.id, 'user_id', me)),
      (gen_random_uuid(), me, 'match',
       jsonb_build_object('match_id', created.id, 'user_id', p_target));
  else
    created := existing;
    update public.matches set status = 'active' where id = created.id and status = 'ended';
  end if;

  return jsonb_build_object(
    'matched', true,
    'match_id', created.id,
    'other', (select to_jsonb(p) - 'email' - 'is_admin' from public.profiles p where p.id = p_target)
  );
end;
$$;

revoke all on function public.swipe_profile(uuid, text, text) from public;
grant execute on function public.swipe_profile(uuid, text, text) to authenticated;

-- Removes my swipe (undo). A match created by that swipe and still without
-- messages is removed too, so undo really undoes.
create or replace function public.undo_swipe(p_target uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  removed integer;
begin
  if me is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  delete from public.swipes where swiper = me and target = p_target;
  get diagnostics removed = row_count;

  delete from public.matches m
  where m.user_a = least(me, p_target)
    and m.user_b = greatest(me, p_target)
    and not exists (select 1 from public.messages msg where msg.match_id = m.id);

  return jsonb_build_object('undone', removed > 0);
end;
$$;

revoke all on function public.undo_swipe(uuid) from public;
grant execute on function public.undo_swipe(uuid) to authenticated;

/* ----------------------------- matches list ----------------------------- */

-- One row per conversation: the other profile (email stripped), the last
-- message, when it happened and how many messages are unread for me.
create or replace function public.my_matches()
returns table (
  match_id uuid,
  status text,
  matched_at timestamp with time zone,
  other jsonb,
  last_message jsonb,
  last_at timestamp with time zone,
  unread integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    m.id as match_id,
    m.status,
    m.created_at as matched_at,
    (select to_jsonb(p) - 'email' - 'is_admin'
       from public.profiles p where p.id = o.other_id) as other,
    (select to_jsonb(msg)
       from public.messages msg
      where msg.match_id = m.id
      order by msg.created_at desc
      limit 1) as last_message,
    coalesce(
      (select max(msg.created_at) from public.messages msg where msg.match_id = m.id),
      m.created_at
    ) as last_at,
    (
      select count(*)::int
      from public.messages msg
      where msg.match_id = m.id
        and msg.sender <> auth.uid()
        and msg.created_at > coalesce(
          (select max(mine.created_at)
             from public.messages mine
            where mine.match_id = m.id and mine.sender = auth.uid()),
          m.created_at
        )
    ) as unread
  from public.matches m
  cross join lateral (
    select case when m.user_a = auth.uid() then m.user_b else m.user_a end as other_id
  ) o
  where (m.user_a = auth.uid() or m.user_b = auth.uid())
    and not public.blocks_between(m.user_a, m.user_b)
  order by last_at desc;
$$;

revoke all on function public.my_matches() from public;
grant execute on function public.my_matches() to authenticated;

/* --------------------------- report and block --------------------------- */

create or replace function public.report_user(
  p_target uuid,
  p_reason text,
  p_message_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  reason text := btrim(coalesce(p_reason, ''));
begin
  if me is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if length(reason) = 0 then
    raise exception 'reason_required';
  end if;

  insert into public.reports (id, reporter, target_user, message_id, reason)
  values (gen_random_uuid(), me, p_target, p_message_id, left(reason, 1000));

  return jsonb_build_object('reported', true);
end;
$$;

revoke all on function public.report_user(uuid, text, uuid) from public;
grant execute on function public.report_user(uuid, text, uuid) to authenticated;

-- Blocking hides the pair from each other's deck and ends their match.
create or replace function public.block_user(p_target uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_target = me then
    raise exception 'self_block';
  end if;

  insert into public.blocks (id, blocker, blocked)
  values (gen_random_uuid(), me, p_target)
  on conflict (blocker, blocked) do nothing;

  update public.matches
     set status = 'ended'
   where user_a = least(me, p_target)
     and user_b = greatest(me, p_target);

  return jsonb_build_object('blocked', true);
end;
$$;

revoke all on function public.block_user(uuid) from public;
grant execute on function public.block_user(uuid) to authenticated;

/* -------------------------------- realtime ------------------------------ */

-- Chat needs postgres_changes on messages; the match list refreshes on matches.
do $$
begin
  alter publication supabase_realtime add table public.messages;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

do $$
begin
  alter publication supabase_realtime add table public.matches;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

commit;
