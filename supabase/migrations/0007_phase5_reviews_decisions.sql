-- 0007 — Phase 5: reviews, joint decision, profile metrics/history.
--
-- Self-contained: runs top-to-bottom on a database that already has 0001–0006.
-- check_function_bodies is disabled first so SQL-language helpers may reference
-- functions/tables created later in this same file (the 42P01 lesson from 0002).
set check_function_bodies = off;

/* ============================ small helpers ============================== */

-- Notification insert that does not depend on another migration's signature.
create or replace function public.phase5_notify(p_user uuid, p_type text, p_payload jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.notifications (id, user_id, type, payload)
  values (gen_random_uuid(), p_user, p_type, coalesce(p_payload, '{}'::jsonb));
$$;

-- Trait level from a 0–100 value (SPEC §8: ≥80 მაღალი, ≥50 საშუალო, else დაბალი).
create or replace function public.metric_level(p_value numeric)
returns text
language sql
immutable
as $$
  select case
    when p_value is null then null
    when p_value >= 80 then 'მაღალი'
    when p_value >= 50 then 'საშუალო'
    else 'დაბალი'
  end;
$$;

/* ========================= review phase windows ========================== */

-- The review phase opens when both finished the room, the room is closed, or the
-- end date has passed (SPEC §7/§8).
create or replace function public.review_phase_open(p_sprint uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.sprints s
    where s.id = p_sprint
      and (
        s.status in ('review', 'closed')
        or (s.end_date is not null and s.end_date < (timezone('Asia/Tbilisi', now()))::date)
        or (
          cardinality(s.members) > 0
          and cardinality(s.finished_by) >= cardinality(s.members)
        )
      )
  );
$$;

-- Double blind unlock: every member submitted, or 7 days after the end date.
create or replace function public.reviews_unlocked(p_sprint uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.sprints s
    where s.id = p_sprint
      and (
        (
          select count(distinct r.reviewer)
          from public.reviews r
          where r.sprint_id = s.id
        ) >= greatest(cardinality(s.members), 1)
        or (
          s.end_date is not null
          and (s.end_date + 7) <= (timezone('Asia/Tbilisi', now()))::date
        )
        or (s.end_date is null and s.created_at + interval '7 days' <= now())
      )
  );
$$;

/* ============================ review state =============================== */

create or replace function public.review_state(p_sprint uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  s public.sprints;
  v_uid uuid := auth.uid();
  v_unlocked boolean;
  v_submitted int;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  select * into s from public.sprints where id = p_sprint;
  if not found then raise exception 'room_not_found'; end if;
  if not (v_uid = any (s.members)) then raise exception 'not_a_member'; end if;

  v_unlocked := public.reviews_unlocked(p_sprint);
  select count(*) into v_submitted from public.reviews r where r.sprint_id = s.id;

  return jsonb_build_object(
    'sprint_id', s.id,
    'sprint_name', s.name,
    'end_date', s.end_date,
    'status', s.status,
    'phase_open', public.review_phase_open(p_sprint),
    'unlocked', v_unlocked,
    'unlock_at', case
      when s.end_date is not null then (s.end_date + 7)::text
      else (s.created_at + interval '7 days')::text
    end,
    'submitted_count', v_submitted,
    'total', cardinality(s.members),
    'my_submitted', exists (
      select 1 from public.reviews r where r.sprint_id = s.id and r.reviewer = v_uid
    ),
    'teammates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'name', p.name,
        'role', p.role,
        'photo_url', p.photo_url,
        'submitted', exists (
          select 1 from public.reviews r
          where r.sprint_id = s.id and r.reviewer = v_uid and r.reviewee = p.id
        )
      ) order by p.name)
      from public.profiles p
      where p.id = any (s.members) and p.id <> v_uid
    ), '[]'::jsonb),
    -- Never exposes the reviewer: anonymous by construction.
    'received', case when v_unlocked then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'q1', r.q1, 'q2', r.q2, 'q3', r.q3, 'q4', r.q4,
        'q5', r.q5, 'q6', r.q6, 'q7', r.q7, 'q8', r.q8,
        'created_at', r.created_at,
        'comment', (
          select jsonb_build_object('id', c.id, 'body', c.body)
          from public.review_comments c
          where c.review_id = r.id
          limit 1
        )
      ) order by r.created_at)
      from public.reviews r
      where r.sprint_id = s.id and r.reviewee = v_uid
    ), '[]'::jsonb) else '[]'::jsonb end,
    'decision', jsonb_build_object(
      'mine', (
        select d."continue" from public.decisions d
        where d.sprint_id = s.id and d.user_id = v_uid
      ),
      'decided', (select count(*) from public.decisions d where d.sprint_id = s.id),
      'total', cardinality(s.members),
      'both', (
        select count(*) from public.decisions d where d.sprint_id = s.id
      ) >= cardinality(s.members),
      'all_yes', (
        select count(*) from public.decisions d where d.sprint_id = s.id
      ) >= cardinality(s.members) and not exists (
        select 1 from public.decisions d
        where d.sprint_id = s.id and d."continue" = false
      ),
      'match_status', (select m.status from public.matches m where m.id = s.match_id)
    )
  );
end;
$$;

/* ============================ submit review ============================== */

create or replace function public.submit_review(
  p_sprint uuid,
  p_reviewee uuid,
  p_q1 integer,
  p_q2 integer,
  p_q3 integer,
  p_q4 integer,
  p_q5 integer,
  p_q6 integer,
  p_q7 boolean,
  p_q8 text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.sprints;
  v_uid uuid := auth.uid();
  v_unlocked boolean;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  select * into s from public.sprints where id = p_sprint;
  if not found then raise exception 'room_not_found'; end if;
  if not (v_uid = any (s.members)) then raise exception 'not_a_member'; end if;
  if p_reviewee = v_uid or not (p_reviewee = any (s.members)) then
    raise exception 'invalid_reviewee';
  end if;
  if not public.review_phase_open(p_sprint) then raise exception 'review_not_open'; end if;

  if p_q1 not between 1 and 5
     or p_q2 not between 1 and 5
     or p_q3 not between 1 and 5
     or p_q5 not between 1 and 5
     or p_q6 not between 1 and 5
     or (p_q4 is not null and p_q4 not between 1 and 5)
     or p_q7 is null then
    raise exception 'invalid_rating';
  end if;

  if exists (
    select 1 from public.reviews r
    where r.sprint_id = p_sprint and r.reviewer = v_uid and r.reviewee = p_reviewee
  ) then
    raise exception 'review_exists';
  end if;

  insert into public.reviews (id, sprint_id, reviewer, reviewee, q1, q2, q3, q4, q5, q6, q7, q8)
  values (
    gen_random_uuid(), p_sprint, v_uid, p_reviewee,
    p_q1::smallint, p_q2::smallint, p_q3::smallint, p_q4::smallint,
    p_q5::smallint, p_q6::smallint, p_q7,
    nullif(btrim(coalesce(p_q8, '')), '')
  );

  v_unlocked := public.reviews_unlocked(p_sprint);
  if v_unlocked then
    perform public.phase5_notify(m, 'reviews_unlocked', jsonb_build_object('sprint_id', p_sprint))
    from unnest(s.members) as m;
  end if;

  return jsonb_build_object('status', 'saved', 'unlocked', v_unlocked);
end;
$$;

/* ======================= one public reply per review ===================== */

create unique index if not exists review_comments_one_per_review
  on public.review_comments (review_id);

create or replace function public.add_review_comment(p_review uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.reviews;
  v_uid uuid := auth.uid();
  v_body text;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  select * into r from public.reviews where id = p_review;
  if not found then raise exception 'review_not_found'; end if;
  if r.reviewee <> v_uid then raise exception 'not_reviewee'; end if;
  if not public.reviews_unlocked(r.sprint_id) then raise exception 'reviews_locked'; end if;

  v_body := btrim(coalesce(p_body, ''));
  if char_length(v_body) < 1 or char_length(v_body) > 1000 then
    raise exception 'invalid_body';
  end if;
  if exists (select 1 from public.review_comments c where c.review_id = p_review) then
    raise exception 'comment_exists';
  end if;

  insert into public.review_comments (id, review_id, author, body)
  values (gen_random_uuid(), p_review, v_uid, v_body);

  return jsonb_build_object('status', 'saved');
end;
$$;

/* =========================== joint decision ============================== */

create or replace function public.submit_decision(p_sprint uuid, p_continue boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.sprints;
  v_uid uuid := auth.uid();
  v_count int;
  v_yes int;
  v_both boolean;
  v_all_yes boolean;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  select * into s from public.sprints where id = p_sprint for update;
  if not found then raise exception 'room_not_found'; end if;
  if not (v_uid = any (s.members)) then raise exception 'not_a_member'; end if;
  -- Review first, then decision (SPEC §8).
  if not public.reviews_unlocked(p_sprint) then raise exception 'reviews_locked'; end if;
  if p_continue is null then raise exception 'invalid_choice'; end if;

  select count(*) into v_count from public.decisions d where d.sprint_id = p_sprint;
  if v_count >= cardinality(s.members) then raise exception 'decision_closed'; end if;

  insert into public.decisions (id, sprint_id, user_id, "continue")
  values (gen_random_uuid(), p_sprint, v_uid, p_continue)
  on conflict (sprint_id, user_id) do update set "continue" = excluded."continue";

  select count(*), count(*) filter (where d."continue")
    into v_count, v_yes
  from public.decisions d
  where d.sprint_id = p_sprint;

  v_both := v_count >= cardinality(s.members);
  v_all_yes := v_both and v_yes = v_count;

  if v_both then
    update public.matches
      set status = case when v_all_yes then 'partnership' else 'ended' end
      where id = s.match_id;
    update public.sprints set status = 'closed' where id = p_sprint;
    perform public.phase5_notify(
      m, 'decision_result',
      jsonb_build_object('sprint_id', p_sprint, 'continue', v_all_yes)
    )
    from unnest(s.members) as m;
  end if;

  return jsonb_build_object(
    'status', 'saved',
    'both', v_both,
    'all_yes', v_all_yes,
    'match_status', case
      when not v_both then 'active'
      when v_all_yes then 'partnership'
      else 'ended'
    end
  );
end;
$$;

/* ====================== deterministic profile metrics =================== */

create or replace function public.compute_profile_metrics(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with my_sprints as (
    select
      s.id,
      s.start_date,
      s.end_date,
      s.stress_date,
      case
        when coalesce(s.end_date, (timezone('Asia/Tbilisi', now()))::date)
             < ((timezone('Asia/Tbilisi', now()))::date - interval '12 months')
          then 0.5
        else 1.0
      end as weight
    from public.sprints s
    where p_user = any (s.members)
      and s.status in ('review', 'closed')
  ),
  my_tasks as (
    select t.*, ms.stress_date
    from public.tasks t
    join my_sprints ms on ms.id = t.sprint_id
    where t.owner = p_user
  ),
  base as (
    select
      (select count(*) from my_sprints) as sprints,
      (select coalesce(sum(weight), 0) from my_sprints) as sprints_weighted,
      (select count(*) from my_tasks) as tasks_taken,
      (select count(*) from my_tasks where status = 'done') as tasks_done,
      (select count(*) from my_tasks
        where status = 'done' and due_date is not null and done_at is not null
          and (timezone('Asia/Tbilisi', done_at))::date <= due_date) as on_time_done,
      (select count(*) from my_tasks
        where status = 'done' and due_date is not null) as on_time_denom,
      (select count(*) from my_tasks
        where status = 'done' and due_date is not null and stress_date is not null
          and due_date >= stress_date and done_at is not null
          and (timezone('Asia/Tbilisi', done_at))::date <= due_date) as stress_on_time,
      (select count(*) from my_tasks
        where status = 'done' and due_date is not null and stress_date is not null
          and due_date >= stress_date) as stress_denom,
      (select count(*) from public.decisions d
        join my_sprints ms on ms.id = d.sprint_id
        where d.user_id = p_user and d."continue") as continue_yes,
      (select count(*) from public.reviews r
        join my_sprints ms on ms.id = r.sprint_id
        where r.reviewee = p_user) as reviews_received
  ),
  calc as (
    select
      b.*,
      case when b.tasks_taken > 0
           then round(100.0 * b.tasks_done / b.tasks_taken, 1) else 0 end as completion,
      case when b.on_time_denom > 0
           then round(100.0 * b.on_time_done / b.on_time_denom, 1) else null end as on_time,
      case when b.stress_denom > 0
           then round(100.0 * b.stress_on_time / b.stress_denom, 1) else null end as after_stress,
      (b.sprints >= 2) as full_analysis
    from base b
  )
  select jsonb_build_object(
    'sprints', sprints,
    'sprints_weighted', sprints_weighted,
    'tasks_taken', tasks_taken,
    'tasks_done', tasks_done,
    'completion', completion,
    'on_time', on_time,
    'on_time_after_stress', after_stress,
    'continue_yes', continue_yes,
    'reviews_received', reviews_received,
    'full_analysis', full_analysis,
    'traits', case when full_analysis then jsonb_build_array(
      jsonb_build_object(
        'key', 'reliability', 'label', 'საიმედოობა',
        'value', completion, 'level', public.metric_level(completion)
      ),
      jsonb_build_object(
        'key', 'punctuality', 'label', 'დროის დაცვა',
        'value', on_time, 'level', public.metric_level(on_time)
      ),
      jsonb_build_object(
        'key', 'stress', 'label', 'სტრესის მართვა',
        'value', after_stress, 'level', public.metric_level(after_stress)
      )
    ) else '[]'::jsonb end
  )
  from calc;
$$;

/* ==================== collaboration history + visibility ================ */

create or replace function public.profile_history(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_is_self boolean;
  v_blocked boolean;
  v_metrics jsonb;
  v_show_traits boolean;
  v_history jsonb;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  select * into v_profile from public.profiles where id = p_user;
  if not found then raise exception 'profile_not_found'; end if;

  v_is_self := (v_uid = p_user);

  if not v_is_self then
    if v_profile.is_hidden or not v_profile.is_complete then
      raise exception 'profile_not_available';
    end if;
    select exists (
      select 1 from public.blocks b
      where (b.blocker = v_uid and b.blocked = p_user)
         or (b.blocker = p_user and b.blocked = v_uid)
    ) into v_blocked;
    if v_blocked then raise exception 'profile_not_available'; end if;
  end if;

  v_metrics := public.compute_profile_metrics(p_user);
  -- Detailed metrics/traits are opt-in and need enough data (SPEC §8/§10).
  v_show_traits := v_is_self
    or (v_profile.show_traits and coalesce((v_metrics->>'full_analysis')::boolean, false));

  select coalesce(
    jsonb_agg(entry order by (entry->>'end_date') desc nulls last),
    '[]'::jsonb
  )
  into v_history
  from (
    select jsonb_build_object(
      'sprint_id', s.id,
      'name', s.name,
      'start_date', s.start_date,
      'end_date', s.end_date,
      'tasks_done', (
        select count(*) from public.tasks t
        where t.sprint_id = s.id and t.status = 'done'
      ),
      'tasks_total', (
        select count(*) from public.tasks t where t.sprint_id = s.id
      ),
      'partner_name', case
        when pp.id is null then null
        when pp.is_hidden then 'წევრი'
        else pp.name
      end,
      'partner_role', pp.role,
      'outcome', (select m.status from public.matches m where m.id = s.match_id),
      'reviews_unlocked', public.reviews_unlocked(s.id)
    ) as entry
    from public.sprints s
    left join public.matches m on m.id = s.match_id
    left join public.profiles pp
      on pp.id = case when m.user_a = p_user then m.user_b else m.user_a end
    where p_user = any (s.members)
      and s.status in ('review', 'closed')
  ) rows;

  return jsonb_build_object(
    'user_id', p_user,
    'is_self', v_is_self,
    'show_traits', v_show_traits,
    'metrics', case
      when v_show_traits then v_metrics
      else jsonb_build_object(
        'sprints', v_metrics->'sprints',
        'tasks_done', v_metrics->'tasks_done',
        'reviews_received', v_metrics->'reviews_received',
        'full_analysis', v_metrics->'full_analysis'
      )
    end,
    'ai_summary', case
      when v_is_self or v_profile.show_traits then v_profile.ai_summary
      else null
    end,
    'history', v_history
  );
end;
$$;

/* ================================ grants ================================ */

grant execute on function public.phase5_notify(uuid, text, jsonb) to authenticated, service_role;
grant execute on function public.metric_level(numeric) to authenticated, service_role;
grant execute on function public.review_phase_open(uuid) to authenticated, service_role;
grant execute on function public.reviews_unlocked(uuid) to authenticated, service_role;
grant execute on function public.review_state(uuid) to authenticated, service_role;
grant execute on function public.submit_review(uuid, uuid, integer, integer, integer, integer, integer, integer, boolean, text) to authenticated, service_role;
grant execute on function public.add_review_comment(uuid, text) to authenticated, service_role;
grant execute on function public.submit_decision(uuid, boolean) to authenticated, service_role;
grant execute on function public.compute_profile_metrics(uuid) to authenticated, service_role;
grant execute on function public.profile_history(uuid) to authenticated, service_role;

create index if not exists reviews_sprint_idx on public.reviews (sprint_id, reviewee);
create index if not exists decisions_sprint_idx on public.decisions (sprint_id);
