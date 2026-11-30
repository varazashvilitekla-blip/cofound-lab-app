-- Phase 4: trial project rooms, Agent 2 plan publishing, Agent 3 room assistant
-- support, and the hourly reminder scheduler's read/claim helpers.
--
-- Self-contained and safe to run top-to-bottom on the schema created by
-- 0001-0005. Every function sets search_path and is ordered after the tables
-- it references.

set check_function_bodies = off;

/* =============================== columns ================================= */

alter table public.sprints
  add column if not exists plan_draft jsonb,
  add column if not exists plan_confirmed uuid[] not null default '{}',
  add column if not exists plan_updated_at timestamp with time zone,
  add column if not exists finished_by uuid[] not null default '{}';

alter table public.room_invites
  add column if not exists responded_at timestamp with time zone;

alter table public.ai_threads
  add column if not exists context_id uuid;

create index if not exists ai_threads_context_idx on public.ai_threads (user_id, agent, context_id);
create index if not exists room_invites_pending_idx on public.room_invites (to_user, status, created_at);
create index if not exists tasks_due_idx on public.tasks (due_date, status);
create index if not exists room_messages_sprint_idx on public.room_messages (sprint_id, created_at);

/* =============================== helpers ================================= */

create or replace function public.notify_user(
  p_user uuid,
  p_type text,
  p_payload jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.notifications (id, user_id, type, payload)
  values (gen_random_uuid(), p_user, p_type, coalesce(p_payload, '{}'::jsonb));
$$;

-- Idempotency gate for the hourly scheduler: true only for the first caller
-- that presents a given key.
create or replace function public.claim_notification(p_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications_sent (key) values (p_key)
  on conflict (key) do nothing;
  return found;
end;
$$;

revoke all on function public.claim_notification(text) from public;
grant execute on function public.claim_notification(text) to service_role;

/* ============================ room invitations ============================ */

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

create or replace function public.room_invite_respond(p_invite uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  inv public.room_invites;
  v_start date;
  v_end date;
  v_stress date;
  v_sprint uuid;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into inv from public.room_invites where id = p_invite for update;
  if not found then raise exception 'invite_not_found'; end if;
  if inv.to_user <> me then raise exception 'not_invitee'; end if;
  if inv.status <> 'pending' then raise exception 'invite_closed'; end if;

  if inv.created_at < now() - interval '48 hours' then
    update public.room_invites set status = 'expired', responded_at = now() where id = inv.id;
    raise exception 'invite_expired';
  end if;

  if not p_accept then
    update public.room_invites set status = 'declined', responded_at = now() where id = inv.id;
    perform public.notify_user(inv.from_user, 'room_invite_declined', jsonb_build_object(
      'invite_id', inv.id, 'match_id', inv.match_id
    ));
    return jsonb_build_object('status', 'declined');
  end if;

  if exists (select 1 from public.sprints s where s.match_id = inv.match_id and s.status <> 'closed') then
    raise exception 'room_exists';
  end if;

  v_start := coalesce(inv.start_date, (timezone('Asia/Tbilisi', now()))::date + 1);
  v_end := v_start + (inv.days - 1);
  v_stress := least(v_end, v_start + greatest(1, round(inv.days * 0.55)::int) - 1);

  insert into public.sprints (
    id, match_id, name, goal, start_date, end_date, stress_date, stress_moment, members, status
  )
  values (
    gen_random_uuid(), inv.match_id, 'საცდელი პროექტი', null,
    v_start, v_end, v_stress, null,
    array[inv.from_user, inv.to_user], 'planning'
  )
  returning id into v_sprint;

  update public.room_invites set status = 'accepted', responded_at = now() where id = inv.id;

  perform public.notify_user(inv.from_user, 'room_invite_accepted', jsonb_build_object(
    'invite_id', inv.id, 'match_id', inv.match_id, 'sprint_id', v_sprint
  ));

  return jsonb_build_object(
    'status', 'accepted', 'sprint_id', v_sprint,
    'start_date', v_start, 'end_date', v_end, 'stress_date', v_stress
  );
end;
$$;

create or replace function public.my_room_invites()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc), '[]'::jsonb)
  from (
    select
      i.id, i.match_id, i.status, i.area, i.days, i.start_date, i.created_at,
      (i.from_user = auth.uid()) as outgoing,
      (i.status = 'pending' and i.created_at < now() - interval '48 hours') as expired,
      jsonb_build_object(
        'id', p.id, 'name', p.name, 'role', p.role, 'photo_url', p.photo_url
      ) as other
    from public.room_invites i
    join public.profiles p
      on p.id = case when i.from_user = auth.uid() then i.to_user else i.from_user end
    where (i.from_user = auth.uid() or i.to_user = auth.uid())
      and i.created_at > now() - interval '21 days'
  ) r;
$$;

/* ============================== room reads =============================== */

create or replace function public.my_rooms()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.last_activity desc nulls last), '[]'::jsonb)
  from (
    select
      s.id, s.match_id, s.name, s.goal, s.status, s.start_date, s.end_date,
      s.stress_date, s.stress_moment,
      greatest(0, s.end_date - (timezone('Asia/Tbilisi', now()))::date) as days_left,
      (s.status = 'active' and s.stress_date <= (timezone('Asia/Tbilisi', now()))::date) as stress_active,
      coalesce(t.total, 0) as total,
      coalesce(t.done, 0) as done,
      jsonb_build_object(
        'id', p.id, 'name', p.name, 'role', p.role, 'photo_url', p.photo_url
      ) as other,
      greatest(
        s.created_at,
        coalesce(t.last_done, s.created_at),
        coalesce(m.last_msg, s.created_at)
      ) as last_activity
    from public.sprints s
    join public.matches ma on ma.id = s.match_id
    join public.profiles p
      on p.id = case when ma.user_a = auth.uid() then ma.user_b else ma.user_a end
    left join lateral (
      select count(*) as total,
             count(*) filter (where status = 'done') as done,
             max(done_at) as last_done
      from public.tasks where sprint_id = s.id
    ) t on true
    left join lateral (
      select max(created_at) as last_msg from public.room_messages where sprint_id = s.id
    ) m on true
    where auth.uid() = any (s.members)
  ) r;
$$;

create or replace function public.room_detail(p_sprint uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.sprints;
  v_result jsonb;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into s from public.sprints where id = p_sprint;
  if not found then raise exception 'room_not_found'; end if;
  if not (auth.uid() = any (s.members)) then raise exception 'not_a_member'; end if;

  select jsonb_build_object(
    'id', s.id,
    'match_id', s.match_id,
    'name', s.name,
    'goal', s.goal,
    'status', s.status,
    'start_date', s.start_date,
    'end_date', s.end_date,
    'stress_date', s.stress_date,
    'stress_moment', s.stress_moment,
    'days_left', greatest(0, s.end_date - (timezone('Asia/Tbilisi', now()))::date),
    'stress_active', (s.status = 'active' and s.stress_date <= (timezone('Asia/Tbilisi', now()))::date),
    'plan', s.plan_draft,
    'plan_confirmed', to_jsonb(s.plan_confirmed),
    'my_plan_confirmed', auth.uid() = any (s.plan_confirmed),
    'finished_by', to_jsonb(s.finished_by),
    'my_finished', auth.uid() = any (s.finished_by),
    'read_only', s.status in ('review', 'closed'),
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'role', p.role, 'photo_url', p.photo_url,
        'skills', p.skills, 'hours', p.hours
      )), '[]'::jsonb)
      from public.profiles p where p.id = any (s.members)
    ),
    'tasks', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'instruction', t.instruction, 'owner', t.owner,
        'status', t.status, 'due_date', t.due_date, 'hours', t.hours,
        'done_at', t.done_at, 'position', t.position,
        'comments', (select count(*) from public.task_comments c where c.task_id = t.id)
      ) order by t.position, t.created_at), '[]'::jsonb)
      from public.tasks t where t.sprint_id = s.id
    ),
    'files', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', f.id, 'name', f.name, 'path', f.path, 'size', f.size,
        'is_result', f.is_result, 'uploader', f.uploader, 'created_at', f.created_at
      ) order by f.created_at desc), '[]'::jsonb)
      from public.room_files f where f.sprint_id = s.id
    ),
    'progress', (
      select jsonb_build_object(
        'total', count(*),
        'done', count(*) filter (where status = 'done'),
        'doing', count(*) filter (where status = 'doing'),
        'overdue', count(*) filter (
          where status <> 'done' and due_date < (timezone('Asia/Tbilisi', now()))::date
        )
      )
      from public.tasks where sprint_id = s.id
    )
  ) into v_result;

  return v_result;
end;
$$;

/* ============================== room writes ============================== */

create or replace function public.room_task_add(
  p_sprint uuid,
  p_title text,
  p_instruction text default null,
  p_due date default null,
  p_hours numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.sprints;
  v_id uuid;
  v_pos integer;
  v_title text := trim(coalesce(p_title, ''));
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into s from public.sprints where id = p_sprint;
  if not found then raise exception 'room_not_found'; end if;
  if not (auth.uid() = any (s.members)) then raise exception 'not_a_member'; end if;
  if s.status in ('review', 'closed') then raise exception 'room_read_only'; end if;
  if char_length(v_title) < 2 then raise exception 'title_too_short'; end if;
  if p_due is not null and p_due < s.start_date then raise exception 'due_before_start'; end if;
  if p_due is not null and p_due > s.end_date then raise exception 'due_after_end'; end if;

  select coalesce(max(position), 0) + 1 into v_pos from public.tasks where sprint_id = p_sprint;

  insert into public.tasks (id, sprint_id, title, instruction, owner, status, due_date, hours, position)
  values (
    gen_random_uuid(), p_sprint, v_title,
    nullif(trim(coalesce(p_instruction, '')), ''),
    auth.uid(), 'todo', p_due, p_hours, v_pos
  )
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'position', v_pos);
end;
$$;

create or replace function public.room_task_update(
  p_task uuid,
  p_status text default null,
  p_title text default null,
  p_instruction text default null,
  p_owner uuid default null,
  p_due date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.tasks;
  s public.sprints;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into t from public.tasks where id = p_task;
  if not found then raise exception 'task_not_found'; end if;
  select * into s from public.sprints where id = t.sprint_id;
  if not (auth.uid() = any (s.members)) then raise exception 'not_a_member'; end if;
  if s.status in ('review', 'closed') then raise exception 'room_read_only'; end if;
  if p_status is not null and p_status not in ('todo', 'doing', 'done') then
    raise exception 'invalid_status';
  end if;

  if p_status is not null and p_status <> t.status then
    if p_status = 'done' then
      update public.tasks set status = 'done', done_at = now() where id = p_task;
    else
      update public.tasks set status = p_status, done_at = null where id = p_task;
    end if;
  end if;

  if p_title is not null or p_instruction is not null or p_owner is not null or p_due is not null then
    if t.status = 'done' then raise exception 'task_frozen'; end if;
    if p_owner is not null and not (p_owner = any (s.members)) then
      raise exception 'owner_not_member';
    end if;
    if p_due is not null and (p_due < s.start_date or p_due > s.end_date) then
      raise exception 'due_outside_sprint';
    end if;
    update public.tasks set
      title = coalesce(nullif(trim(p_title), ''), title),
      instruction = coalesce(p_instruction, instruction),
      owner = coalesce(p_owner, owner),
      due_date = coalesce(p_due, due_date)
    where id = p_task;
  end if;

  select * into t from public.tasks where id = p_task;
  return jsonb_build_object(
    'id', t.id, 'status', t.status, 'done_at', t.done_at, 'title', t.title,
    'instruction', t.instruction, 'owner', t.owner, 'due_date', t.due_date
  );
end;
$$;

create or replace function public.room_task_comment(p_task uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_body text := trim(coalesce(p_body, ''));
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.task_sprint_member(p_task) then raise exception 'not_a_member'; end if;
  if char_length(v_body) < 1 then raise exception 'comment_empty'; end if;

  insert into public.task_comments (id, task_id, author, body)
  values (gen_random_uuid(), p_task, auth.uid(), v_body)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'body', v_body, 'author', auth.uid(), 'created_at', now());
end;
$$;

create or replace function public.room_file_add(
  p_sprint uuid,
  p_path text,
  p_name text,
  p_size bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  s public.sprints;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into s from public.sprints where id = p_sprint;
  if not found then raise exception 'room_not_found'; end if;
  if not (auth.uid() = any (s.members)) then raise exception 'not_a_member'; end if;
  if s.status in ('review', 'closed') then raise exception 'room_read_only'; end if;
  if p_path not like p_sprint::text || '/%' then raise exception 'invalid_path'; end if;

  insert into public.room_files (id, sprint_id, uploader, path, name, size)
  values (gen_random_uuid(), p_sprint, auth.uid(), p_path, coalesce(nullif(p_name, ''), 'file'), p_size)
  returning id into v_id;

  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.room_file_set_result(p_file uuid, p_result boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  f public.room_files;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into f from public.room_files where id = p_file;
  if not found then raise exception 'file_not_found'; end if;
  if not public.sprint_member(f.sprint_id) then raise exception 'not_a_member'; end if;

  update public.room_files set is_result = coalesce(p_result, true) where id = p_file;
  return jsonb_build_object('id', p_file, 'is_result', coalesce(p_result, true));
end;
$$;

/* ============================ plan confirmation ========================== */

-- Stores a validated plan from Agent 2 and records the requesting member's
-- confirmation. Called by the server with the service role.
create or replace function public.room_plan_store(
  p_sprint uuid,
  p_plan jsonb,
  p_user uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.sprints;
  v_task jsonb;
  v_owner uuid;
  v_due date;
begin
  select * into s from public.sprints where id = p_sprint for update;
  if not found then raise exception 'room_not_found'; end if;
  if not (p_user = any (s.members)) then raise exception 'not_a_member'; end if;
  if s.status <> 'planning' then raise exception 'room_not_planning'; end if;
  if p_plan is null or jsonb_typeof(p_plan->'tasks') <> 'array' then
    raise exception 'invalid_plan';
  end if;

  for v_task in select * from jsonb_array_elements(p_plan->'tasks') loop
    v_owner := nullif(v_task->>'owner', '')::uuid;
    if v_owner is null or not (v_owner = any (s.members)) then
      raise exception 'plan_owner_not_member';
    end if;
    v_due := nullif(v_task->>'due_date', '')::date;
    if v_due is null or v_due < s.start_date or v_due > s.end_date then
      raise exception 'plan_due_outside_sprint';
    end if;
  end loop;

  update public.sprints
  set plan_draft = p_plan,
      plan_confirmed = array[p_user],
      plan_updated_at = now()
  where id = p_sprint;

  return jsonb_build_object(
    'sprint_id', p_sprint,
    'confirmed', to_jsonb(array[p_user]),
    'status', 'planning'
  );
end;
$$;

revoke all on function public.room_plan_store(uuid, jsonb, uuid) from public;
grant execute on function public.room_plan_store(uuid, jsonb, uuid) to service_role;

-- Records one member's confirmation and materialises the plan once every
-- member has confirmed. Service role only; the client calls the *_self wrapper.
create or replace function public.room_plan_confirm(p_sprint uuid, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.sprints;
  v_plan jsonb;
  v_task jsonb;
  v_confirmed uuid[];
  v_pos integer := 0;
begin
  select * into s from public.sprints where id = p_sprint for update;
  if not found then raise exception 'room_not_found'; end if;
  if not (p_user = any (s.members)) then raise exception 'not_a_member'; end if;

  if s.status <> 'planning' then
    return jsonb_build_object('status', s.status, 'activated', false, 'confirmed', to_jsonb(s.plan_confirmed));
  end if;
  if s.plan_draft is null then raise exception 'no_plan'; end if;

  v_confirmed := s.plan_confirmed;
  if not (p_user = any (v_confirmed)) then
    v_confirmed := v_confirmed || p_user;
  end if;
  update public.sprints set plan_confirmed = v_confirmed where id = p_sprint;

  if cardinality(v_confirmed) < cardinality(s.members) then
    return jsonb_build_object('status', 'planning', 'activated', false, 'confirmed', to_jsonb(v_confirmed));
  end if;

  v_plan := s.plan_draft;
  delete from public.tasks where sprint_id = p_sprint;

  for v_task in select * from jsonb_array_elements(coalesce(v_plan->'tasks', '[]'::jsonb)) loop
    v_pos := v_pos + 1;
    insert into public.tasks (id, sprint_id, title, instruction, owner, status, due_date, hours, position)
    values (
      gen_random_uuid(), p_sprint,
      coalesce(nullif(v_task->>'title', ''), 'დავალება'),
      nullif(v_task->>'instruction', ''),
      nullif(v_task->>'owner', '')::uuid,
      'todo',
      nullif(v_task->>'due_date', '')::date,
      nullif(v_task->>'hours', '')::numeric,
      v_pos
    );
  end loop;

  update public.sprints set
    name = coalesce(nullif(v_plan->>'name', ''), name),
    goal = nullif(v_plan->>'goal', ''),
    template_id = nullif(v_plan->>'template_id', ''),
    start_date = coalesce(nullif(v_plan->>'start_date', '')::date, start_date),
    end_date = coalesce(nullif(v_plan->>'end_date', '')::date, end_date),
    stress_date = coalesce(nullif(v_plan->>'stress_date', '')::date, stress_date),
    stress_moment = nullif(v_plan->>'stress_moment', ''),
    status = 'active',
    plan_confirmed = '{}'
  where id = p_sprint;

  perform public.notify_user(m, 'sprint_started', jsonb_build_object(
    'sprint_id', p_sprint, 'name', coalesce(v_plan->>'name', s.name)
  ))
  from unnest(s.members) as m;

  return jsonb_build_object('status', 'active', 'activated', true, 'tasks', v_pos);
end;
$$;

revoke all on function public.room_plan_confirm(uuid, uuid) from public;
grant execute on function public.room_plan_confirm(uuid, uuid) to service_role;

create or replace function public.room_plan_confirm_self(p_sprint uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return public.room_plan_confirm(p_sprint, auth.uid());
end;
$$;

-- Replaces the sprint idea. Sensitive: the server confirms with the user first.
-- Allowed only while no task is done and at most 3 times per match.
create or replace function public.room_plan_replace(
  p_sprint uuid,
  p_plan jsonb,
  p_actor uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.sprints;
  m public.matches;
  v_task jsonb;
  v_pos integer := 0;
  v_changes integer;
begin
  select * into s from public.sprints where id = p_sprint for update;
  if not found then raise exception 'room_not_found'; end if;
  if not (p_actor = any (s.members)) then raise exception 'not_a_member'; end if;
  if s.status <> 'active' then raise exception 'room_not_active'; end if;
  if exists (select 1 from public.tasks where sprint_id = p_sprint and status = 'done') then
    raise exception 'task_already_done';
  end if;

  select * into m from public.matches where id = s.match_id for update;
  if m.idea_changes >= 3 then raise exception 'idea_change_limit'; end if;

  delete from public.tasks where sprint_id = p_sprint;
  for v_task in select * from jsonb_array_elements(coalesce(p_plan->'tasks', '[]'::jsonb)) loop
    v_pos := v_pos + 1;
    insert into public.tasks (id, sprint_id, title, instruction, owner, status, due_date, hours, position)
    values (
      gen_random_uuid(), p_sprint,
      coalesce(nullif(v_task->>'title', ''), 'დავალება'),
      nullif(v_task->>'instruction', ''),
      nullif(v_task->>'owner', '')::uuid,
      'todo',
      nullif(v_task->>'due_date', '')::date,
      nullif(v_task->>'hours', '')::numeric,
      v_pos
    );
  end loop;

  update public.matches set idea_changes = idea_changes + 1 where id = s.match_id
  returning idea_changes into v_changes;

  update public.sprints set
    name = coalesce(nullif(p_plan->>'name', ''), name),
    goal = nullif(p_plan->>'goal', ''),
    template_id = nullif(p_plan->>'template_id', ''),
    stress_date = coalesce(nullif(p_plan->>'stress_date', '')::date, stress_date),
    stress_moment = nullif(p_plan->>'stress_moment', ''),
    plan_draft = p_plan,
    plan_confirmed = array[p_actor],
    plan_updated_at = now()
  where id = p_sprint;

  perform public.notify_user(mem, 'sprint_idea_changed', jsonb_build_object(
    'sprint_id', p_sprint, 'by', p_actor, 'changes_left', 3 - v_changes
  ))
  from unnest(s.members) as mem
  where mem <> p_actor;

  return jsonb_build_object('ok', true, 'tasks', v_pos, 'idea_changes', v_changes, 'left', 3 - v_changes);
end;
$$;

revoke all on function public.room_plan_replace(uuid, jsonb, uuid) from public;
grant execute on function public.room_plan_replace(uuid, jsonb, uuid) to service_role;

/* ================================ room end =============================== */

create or replace function public.room_finish(p_sprint uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.sprints;
  v_finished uuid[];
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into s from public.sprints where id = p_sprint for update;
  if not found then raise exception 'room_not_found'; end if;
  if not (auth.uid() = any (s.members)) then raise exception 'not_a_member'; end if;
  if s.status in ('review', 'closed') then
    return jsonb_build_object('status', s.status, 'finished_by', to_jsonb(s.finished_by));
  end if;

  v_finished := s.finished_by;
  if not (auth.uid() = any (v_finished)) then v_finished := v_finished || auth.uid(); end if;

  if cardinality(v_finished) >= cardinality(s.members) then
    update public.sprints set finished_by = v_finished, status = 'review' where id = p_sprint;
    perform public.notify_user(m, 'room_finished', jsonb_build_object('sprint_id', p_sprint))
    from unnest(s.members) as m;
    return jsonb_build_object('status', 'review', 'finished_by', to_jsonb(v_finished));
  end if;

  update public.sprints set finished_by = v_finished where id = p_sprint;
  return jsonb_build_object('status', 'active', 'finished_by', to_jsonb(v_finished));
end;
$$;

/* ========================= scheduler read helpers ======================== */

create or replace function public.sched_task_reminders()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
  from (
    select
      t.id as task_id, t.title, t.due_date, t.sprint_id, s.name as sprint_name,
      (t.due_date - (timezone('Asia/Tbilisi', now()))::date) as days_left,
      p.id as user_id, p.name as user_name, p.email as user_email, p.email_prefs
    from public.tasks t
    join public.sprints s on s.id = t.sprint_id
    join public.profiles p on p.id = t.owner
    where t.status <> 'done'
      and s.status = 'active'
      and t.due_date in (
        (timezone('Asia/Tbilisi', now()))::date + 1,
        (timezone('Asia/Tbilisi', now()))::date + 2
      )
  ) r;
$$;

create or replace function public.sched_stress_today()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
  from (
    select
      s.id as sprint_id, s.name as sprint_name, s.stress_date, s.stress_moment,
      p.id as user_id, p.name as user_name, p.email as user_email, p.email_prefs
    from public.sprints s
    join public.profiles p on p.id = any (s.members)
    where s.status = 'active'
      and s.stress_date = (timezone('Asia/Tbilisi', now()))::date
  ) r;
$$;

create or replace function public.sched_inactive_rooms()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
  from (
    select
      s.id as sprint_id, s.name as sprint_name,
      p.id as user_id, p.name as user_name, p.email as user_email, p.email_prefs,
      a.last_activity
    from public.sprints s
    join public.profiles p on p.id = any (s.members)
    join lateral (
      select greatest(
        s.created_at,
        coalesce((select max(created_at) from public.room_messages where sprint_id = s.id), s.created_at),
        coalesce((select max(done_at) from public.tasks where sprint_id = s.id), s.created_at),
        coalesce((select max(created_at) from public.room_files where sprint_id = s.id), s.created_at)
      ) as last_activity
    ) a on true
    where s.status = 'active'
      and a.last_activity < now() - interval '3 days'
  ) r;
$$;

create or replace function public.sched_stale_invites()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
  from (
    select
      i.id as invite_id, i.match_id, i.days, i.area, i.created_at,
      p.id as user_id, p.name as user_name, p.email as user_email, p.email_prefs,
      f.name as from_name
    from public.room_invites i
    join public.profiles p on p.id = i.to_user
    join public.profiles f on f.id = i.from_user
    where i.status = 'pending'
      and i.created_at < now() - interval '24 hours'
      and i.created_at > now() - interval '48 hours'
  ) r;
$$;

revoke all on function public.sched_task_reminders() from public;
revoke all on function public.sched_stress_today() from public;
revoke all on function public.sched_inactive_rooms() from public;
revoke all on function public.sched_stale_invites() from public;
grant execute on function public.sched_task_reminders() to service_role;
grant execute on function public.sched_stress_today() to service_role;
grant execute on function public.sched_inactive_rooms() to service_role;
grant execute on function public.sched_stale_invites() to service_role;

/* ================================ realtime =============================== */

do $$
declare
  t text;
begin
  foreach t in array array[
    'room_messages', 'room_files', 'tasks', 'sprints', 'room_invites', 'notifications', 'task_comments'
  ] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end;
$$;
