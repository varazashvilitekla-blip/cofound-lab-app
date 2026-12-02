-- 0012: roles can be typed by hand under "სხვა". A hand-typed role counts as
-- "სხვა" for ranking (looking_for) and for the Discover role filter.
-- Same function as 0008, two conditions extended.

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
        where lf = p.role or (lf = 'სხვა' and p.role not in ('მარკეტერი', 'დიზაინერი', 'დეველოპერი', 'ბიზნესი / პროდუქტი'))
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
        or (p_filters -> 'roles' ? 'სხვა' and p.role not in ('მარკეტერი', 'დიზაინერი', 'დეველოპერი', 'ბიზნესი / პროდუქტი'))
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
