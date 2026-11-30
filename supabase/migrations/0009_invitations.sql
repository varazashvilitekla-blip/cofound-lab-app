-- 0009 — Invitations.
--
-- Product decision: a right swipe (heart) or a super swipe is a *delivered
-- invitation*, not a hidden like. The state lives on the existing swipes row,
-- so there is exactly one record per (inviter, invitee) pair and the deck's
-- existing "already swiped" exclusion keeps working unchanged.
--
--   pending   -> open invitation, listed for the invitee, expires in 14 days
--   accepted  -> match created (either by accepting or by a mutual right swipe)
--   declined  -> invitee said no; the inviter is never told, no match is made
--   expired   -> 14 days passed without an answer
--
-- Self-contained: needs only 0002 (tables/RLS) and 0005 (blocks_between,
-- discover_deck). Safe to run top-to-bottom on a fresh database and safe to
-- re-run.

set check_function_bodies = off;

begin;

/* -------------------------------- columns -------------------------------- */

alter table public.swipes
  add column if not exists status text not null default 'pending',
  add column if not exists responded_at timestamp with time zone,
  add column if not exists expires_at timestamp with time zone not null
    default (now() + interval '14 days');

alter table public.swipes drop constraint if exists swipes_status_check;
alter table public.swipes
  add constraint swipes_status_check
  check (status in ('pending', 'accepted', 'declined', 'expired'));

create index if not exists swipes_target_status_idx
  on public.swipes (target, status, expires_at desc);
create index if not exists swipes_swiper_status_idx
  on public.swipes (swiper, status, expires_at desc);

/* -------------------------------- backfill ------------------------------- */

-- Rows written before this migration were hidden likes. Close the ones that
-- already produced a match, close passes, and let the remaining likes expire
-- 14 days after they were made — nothing older than the window is delivered.

update public.swipes s
   set status = 'accepted',
       responded_at = s.created_at
 where s.action in ('like', 'super')
   and exists (
     select 1 from public.matches m
      where m.user_a = least(s.swiper, s.target)
        and m.user_b = greatest(s.swiper, s.target)
   );

update public.swipes
   set status = 'declined',
       responded_at = created_at,
       expires_at = created_at
 where action = 'pass';

update public.swipes
   set expires_at = created_at + interval '14 days'
 where status = 'pending';

/* ------------------------------ expiry sweep ----------------------------- */

create or replace function public.expire_invitations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  changed integer;
begin
  update public.swipes
     set status = 'expired',
         responded_at = now()
   where status = 'pending'
     and expires_at <= now();
  get diagnostics changed = row_count;
  return changed;
end;
$$;

revoke all on function public.expire_invitations() from public;
grant execute on function public.expire_invitations() to authenticated, service_role;

/* --------------------------- swipe = invitation -------------------------- */

-- Right/super swipe: records the invitation and notifies the invitee. A mutual
-- right swipe is still an instant match and closes both invitations.
-- A pass stays a private "no" and is not an invitation.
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
  had_row boolean;
  recent integer;
  reciprocal public.swipes;
  existing public.matches;
  created public.matches;
  invite public.swipes;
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

  select exists (
    select 1 from public.swipes s where s.swiper = me and s.target = p_target
  ) into had_row;

  /* A pass is not an invitation: no quota, no notification. */
  if p_action = 'pass' then
    insert into public.swipes (id, swiper, target, action, note, status, responded_at, expires_at)
    values (gen_random_uuid(), me, p_target, 'pass', nullif(btrim(coalesce(p_note, '')), ''),
            'declined', now(), now())
    on conflict (swiper, target) do update
      set action = 'pass',
          note = null,
          status = 'declined',
          responded_at = now(),
          expires_at = now(),
          created_at = now();

    delete from public.notifications
     where user_id = p_target
       and type = 'invite_received'
       and payload ->> 'user_id' = me::text;

    return jsonb_build_object('matched', false, 'invited', false);
  end if;

  /* Anti-spam: at most 20 delivered invitations per user in any 24 hours.
     Distinct targets, so re-swiping the same person never consumes quota. */
  if not had_row then
    select count(distinct s.target) into recent
      from public.swipes s
     where s.swiper = me
       and s.action in ('like', 'super')
       and s.created_at > now() - interval '24 hours';

    if recent >= 20 then
      raise exception 'invite_limit'
        using errcode = 'P0001',
              detail = 'დღეში მაქსიმუმ 20 მოწვევის გაგზავნა შესაძლებელია. სცადე ხვალ.';
    end if;
  end if;

  insert into public.swipes (id, swiper, target, action, note, status, responded_at, expires_at)
  values (gen_random_uuid(), me, p_target, p_action, nullif(btrim(coalesce(p_note, '')), ''),
          'pending', null, now() + interval '14 days')
  on conflict (swiper, target) do update
    set action = excluded.action,
        note = excluded.note,
        status = 'pending',
        responded_at = null,
        expires_at = now() + interval '14 days',
        created_at = now()
  returning * into invite;

  /* Mutual right swipe: instant match, both invitations closed. */
  select * into reciprocal
    from public.swipes s
   where s.swiper = p_target
     and s.target = me
     and s.action in ('like', 'super')
     and s.status in ('pending', 'accepted')
   limit 1;

  if reciprocal.id is null then
    insert into public.notifications (id, user_id, type, payload)
    values (gen_random_uuid(), p_target, 'invite_received',
            jsonb_build_object(
              'invite_id', invite.id,
              'user_id', me,
              'note', invite.note,
              'action', invite.action
            ));

    return jsonb_build_object(
      'matched', false,
      'invited', true,
      'invite_id', invite.id,
      'expires_at', invite.expires_at,
      'other', (select to_jsonb(p) - 'email' - 'is_admin' from public.profiles p where p.id = p_target)
    );
  end if;

  update public.swipes
     set status = 'accepted',
         responded_at = now()
   where id in (invite.id, reciprocal.id);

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

  /* The pending invitations are answered by the match itself. */
  delete from public.notifications
   where type = 'invite_received'
     and (
       (user_id = me and payload ->> 'user_id' = p_target::text)
       or (user_id = p_target and payload ->> 'user_id' = me::text)
     );

  return jsonb_build_object(
    'matched', true,
    'match_id', created.id,
    'invited', false,
    'other', (select to_jsonb(p) - 'email' - 'is_admin' from public.profiles p where p.id = p_target)
  );
end;
$$;

revoke all on function public.swipe_profile(uuid, text, text) from public;
grant execute on function public.swipe_profile(uuid, text, text) to authenticated;

/* --------------------------- accept or decline --------------------------- */

-- Called by the invitee. Accept creates the match (ordered pair, same row the
-- mutual-swipe path creates) and tells the inviter; decline is silent.
create or replace function public.respond_invitation(
  p_invite uuid,
  p_accept boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  inv public.swipes;
  existing public.matches;
  created public.matches;
  low uuid;
  high uuid;
  other jsonb;
begin
  if me is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select * into inv
    from public.swipes s
   where s.id = p_invite
     and s.target = me
     and s.action in ('like', 'super');

  if inv.id is null or inv.status = 'declined' then
    raise exception 'invite_not_found';
  end if;

  other := (select to_jsonb(p) - 'email' - 'is_admin' from public.profiles p where p.id = inv.swiper);

  /* Idempotent: a second accept returns the match that already exists. */
  if inv.status = 'accepted' then
    select * into existing
      from public.matches
     where user_a = least(me, inv.swiper)
       and user_b = greatest(me, inv.swiper);
    if existing.id is null then
      raise exception 'invite_not_found';
    end if;
    return jsonb_build_object(
      'matched', true,
      'match_id', existing.id,
      'other', other
    );
  end if;

  if inv.status = 'expired' or inv.expires_at <= now() then
    update public.swipes
       set status = 'expired',
           responded_at = coalesce(responded_at, now())
     where id = inv.id
       and status = 'pending';
    raise exception 'invite_expired';
  end if;

  if not p_accept then
    update public.swipes
       set status = 'declined',
           responded_at = now()
     where id = inv.id;

    /* The invitee must never see the inviter in the deck again: record a
       private pass so the deck's "already swiped" rule excludes them. */
    insert into public.swipes (id, swiper, target, action, note, status, responded_at, expires_at)
    values (gen_random_uuid(), me, inv.swiper, 'pass', null, 'declined', now(), now())
    on conflict (swiper, target) do update
      set action = 'pass',
          status = 'declined',
          responded_at = now(),
          expires_at = now();

    delete from public.notifications
     where user_id = me
       and type = 'invite_received'
       and payload ->> 'invite_id' = inv.id::text;

    return jsonb_build_object('matched', false, 'declined', true);
  end if;

  low := least(me, inv.swiper);
  high := greatest(me, inv.swiper);

  select * into existing from public.matches where user_a = low and user_b = high;

  if existing.id is null then
    insert into public.matches (id, user_a, user_b)
    values (gen_random_uuid(), low, high)
    returning * into created;
  else
    created := existing;
    update public.matches set status = 'active' where id = created.id and status = 'ended';
  end if;

  update public.swipes
     set status = 'accepted',
         responded_at = now()
   where id = inv.id;

  /* Close the pair from the invitee's side too. */
  insert into public.swipes (id, swiper, target, action, note, status, responded_at, expires_at)
  values (gen_random_uuid(), me, inv.swiper, 'like', null, 'accepted', now(),
          now() + interval '14 days')
  on conflict (swiper, target) do update
    set status = 'accepted',
        responded_at = now();

  insert into public.notifications (id, user_id, type, payload)
  values
    (gen_random_uuid(), inv.swiper, 'invite_accepted',
     jsonb_build_object('match_id', created.id, 'user_id', me)),
    (gen_random_uuid(), me, 'match',
     jsonb_build_object('match_id', created.id, 'user_id', inv.swiper));

  delete from public.notifications
   where user_id = me
     and type = 'invite_received'
     and payload ->> 'invite_id' = inv.id::text;

  return jsonb_build_object(
    'matched', true,
    'match_id', created.id,
    'other', other
  );
end;
$$;

revoke all on function public.respond_invitation(uuid, boolean) from public;
grant execute on function public.respond_invitation(uuid, boolean) to authenticated;

/* ------------------------------- listings -------------------------------- */

-- Incoming pending invitations for the Matches tab.
create or replace function public.my_invitations()
returns table (
  invite_id uuid,
  action text,
  note text,
  created_at timestamp with time zone,
  expires_at timestamp with time zone,
  other jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.id as invite_id,
    s.action,
    s.note,
    s.created_at,
    s.expires_at,
    (select to_jsonb(p) - 'email' - 'is_admin' from public.profiles p where p.id = s.swiper) as other
  from public.swipes s
  where auth.uid() is not null
    and s.target = auth.uid()
    and s.action in ('like', 'super')
    and s.status = 'pending'
    and s.expires_at > now()
    and not public.blocks_between(s.swiper, auth.uid())
  order by s.created_at desc
  limit 50;
$$;

revoke all on function public.my_invitations() from public;
grant execute on function public.my_invitations() to authenticated;

-- Pending invitations I sent ("გაგზავნილი").
create or replace function public.my_sent_invitations()
returns table (
  invite_id uuid,
  action text,
  note text,
  created_at timestamp with time zone,
  expires_at timestamp with time zone,
  other jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.id as invite_id,
    s.action,
    s.note,
    s.created_at,
    s.expires_at,
    (select to_jsonb(p) - 'email' - 'is_admin' from public.profiles p where p.id = s.target) as other
  from public.swipes s
  where auth.uid() is not null
    and s.swiper = auth.uid()
    and s.action in ('like', 'super')
    and s.status = 'pending'
    and s.expires_at > now()
    and not public.blocks_between(auth.uid(), s.target)
  order by s.created_at desc
  limit 50;
$$;

revoke all on function public.my_sent_invitations() from public;
grant execute on function public.my_sent_invitations() to authenticated;

/* ------------------------------- undo swipe ------------------------------ */

-- Undo also withdraws a still-pending invitation so the invitee stops seeing it.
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

  delete from public.notifications
   where user_id = p_target
     and type = 'invite_received'
     and payload ->> 'user_id' = me::text;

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

/* -------------------------------- realtime ------------------------------- */

-- The Matches tab badge listens for invite_received inserts (RLS still filters
-- the stream to the caller's own notifications).
do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

commit;

/* ---------------------------------------------------------------------------
   Manual acceptance test (run AFTER applying this file).

   Paste the block below into the SQL editor with two real auth.users ids.
   Everything runs inside begin ... rollback, so no real row is kept.
   It asserts: A likes B -> invitation delivered -> B sees it -> B accepts ->
   exactly one match row exists -> A got the invite_accepted notification.

-- begin;
--
-- do $$
-- declare
--   a uuid := 'REPLACE_WITH_AUTH_USER_A';
--   b uuid := 'REPLACE_WITH_AUTH_USER_B';
--   invite_id uuid;
--   result jsonb;
--   found integer;
-- begin
--   -- A likes B: must become a delivered invitation, not a hidden like.
--   perform set_config('request.jwt.claims',
--     json_build_object('sub', a::text, 'role', 'authenticated')::text, true);
--   result := public.swipe_profile(b, 'like', 'მოწვევა ტესტიდან');
--   if (result ->> 'invited')::boolean is not true then
--     raise exception 'FAIL: like did not create an invitation: %', result;
--   end if;
--   invite_id := (result ->> 'invite_id')::uuid;
--
--   -- B sees it in the Matches tab.
--   perform set_config('request.jwt.claims',
--     json_build_object('sub', b::text, 'role', 'authenticated')::text, true);
--   if not exists (select 1 from public.my_invitations() i where i.invite_id = invite_id) then
--     raise exception 'FAIL: B does not see the invitation';
--   end if;
--
--   -- B accepts: a real match row appears.
--   result := public.respond_invitation(invite_id, true);
--   if (result ->> 'matched')::boolean is not true then
--     raise exception 'FAIL: accept did not create a match: %', result;
--   end if;
--   select count(*) into found from public.matches m
--    where m.user_a = least(a, b) and m.user_b = greatest(a, b);
--   if found <> 1 then
--     raise exception 'FAIL: expected 1 match row, found %', found;
--   end if;
--
--   -- A is told about the acceptance.
--   if not exists (select 1 from public.notifications n
--                   where n.user_id = a and n.type = 'invite_accepted') then
--     raise exception 'FAIL: A got no invite_accepted notification';
--   end if;
--
--   raise notice 'PASS: invitation -> visible -> accepted -> match';
-- end $$;
--
-- rollback;
--------------------------------------------------------------------------- */
