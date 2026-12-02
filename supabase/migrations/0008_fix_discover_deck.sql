-- 0008 — Fix public.discover_deck (Phase 3 matching was completely broken).
--
-- Bug: the function projected a whole-row composite (`select p, ...` into the
-- CTE `candidates`) and the outer query then wrote `candidates.p.created_at`.
-- Postgres parses a three-part name as schema.table.column, so it looked for
-- schema "candidates" / table "p" and aborted with
--   42P01: missing FROM-clause entry for table "p"
-- Since discover_deck is what the Discover screen calls, the client never got a
-- deck, never swiped, and public.swipes stayed empty for every user.
--
-- Fix: no composite column projection anywhere. The CTE returns plain scalars
-- plus the already-serialised profile jsonb, and the outer query orders by the
-- CTE's own columns. The returned jsonb shape is unchanged, so the client needs
-- no change.
--
-- Self-contained: only replaces one function and re-asserts its grants. Does not
-- depend on 0006/0007, so it can be run before or after them.

set check_function_bodies = off;

begin;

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
  scored as (
    select
      to_jsonb(p) - 'email' - 'is_admin' as profile,
      p.created_at as created_at,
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
  select sc.profile
  from scored sc
  order by sc.role_hits desc, sc.interest_hits desc, sc.created_at desc
  limit greatest(1, least(50, coalesce(p_limit, 20)))
  offset greatest(0, coalesce(p_offset, 0));
$$;

revoke all on function public.discover_deck(jsonb, integer, integer) from public;
grant execute on function public.discover_deck(jsonb, integer, integer) to authenticated;

commit;

-- Reviewed while fixing this, no change needed:
--   * public.swipe_profile (0005) references `p.` only inside a real FROM item
--     (`from public.profiles p where p.id = p_target`), so it has no composite
--     reference and no 42P01 risk. Its writes only failed because the deck never
--     rendered a card to swipe.
--   * public.undo_swipe (0005) — the client's "undo" RPC — uses a row alias on
--     DELETE (`delete from public.matches m`), which is valid syntax, and reads
--     only `m.*` columns. No composite reference, no change needed.
