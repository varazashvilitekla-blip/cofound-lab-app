-- 0004 — profile bootstrap fix.
--
-- Accounts created before 0002 had no `profiles` row: the on_auth_user_created
-- trigger did not exist yet, so onboarding/saving failed for them. This file
--  1. backfills a profile row for every existing auth user that lacks one,
--  2. re-asserts the signup trigger (idempotent),
--  3. adds `save_my_profile(jsonb)`, an upsert keyed on auth.uid() so the client
--     never supplies the id and a missing row can never block a save.
--
-- Self-contained and safe to re-run.

set check_function_bodies = off;

begin;

/* 1. Backfill ------------------------------------------------------------ */

insert into public.profiles (id, email, name)
select
  u.id,
  u.email,
  coalesce(
    nullif(u.raw_user_meta_data ->> 'name', ''),
    nullif(u.raw_user_meta_data ->> 'full_name', ''),
    ''
  )
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;

/* 2. Signup trigger ------------------------------------------------------ */

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, name)
  values (
    new.id,
    new.email,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      ''
    )
  )
  on conflict (id) do nothing;
  return new;
exception when others then
  -- Never block sign-up because of profile bootstrapping.
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

/* 3. Upsert keyed on auth.uid() ----------------------------------------- */

-- `is_admin` is intentionally not writable here; the profiles_guard trigger
-- would reject it anyway.
create or replace function public.save_my_profile(payload jsonb)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  saved public.profiles;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  insert into public.profiles (
    id, email, name, photo_url, role, skills, looking_for, goal, hours, city,
    languages, bio, interests, linkedin, portfolio, is_complete
  )
  values (
    uid,
    nullif(payload ->> 'email', ''),
    coalesce(payload ->> 'name', ''),
    nullif(payload ->> 'photo_url', ''),
    nullif(payload ->> 'role', ''),
    array(select jsonb_array_elements_text(coalesce(payload -> 'skills', '[]'::jsonb))),
    array(select jsonb_array_elements_text(coalesce(payload -> 'looking_for', '[]'::jsonb))),
    nullif(payload ->> 'goal', ''),
    nullif(payload ->> 'hours', ''),
    nullif(payload ->> 'city', ''),
    array(select jsonb_array_elements_text(coalesce(payload -> 'languages', '[]'::jsonb))),
    nullif(payload ->> 'bio', ''),
    array(select jsonb_array_elements_text(coalesce(payload -> 'interests', '[]'::jsonb))),
    nullif(payload ->> 'linkedin', ''),
    nullif(payload ->> 'portfolio', ''),
    true
  )
  on conflict (id) do update set
    email = coalesce(excluded.email, public.profiles.email),
    name = excluded.name,
    photo_url = coalesce(excluded.photo_url, public.profiles.photo_url),
    role = excluded.role,
    skills = excluded.skills,
    looking_for = excluded.looking_for,
    goal = excluded.goal,
    hours = excluded.hours,
    city = excluded.city,
    languages = excluded.languages,
    bio = excluded.bio,
    interests = excluded.interests,
    linkedin = excluded.linkedin,
    portfolio = excluded.portfolio,
    is_complete = true,
    updated_at = now()
  returning * into saved;

  return saved;
end;
$$;

revoke all on function public.save_my_profile(jsonb) from public;
grant execute on function public.save_my_profile(jsonb) to authenticated;

commit;
