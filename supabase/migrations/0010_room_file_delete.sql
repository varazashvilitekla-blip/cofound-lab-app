-- 0010 — Delete a file from a Project Room (any room member, while the room is editable).
-- Self-contained; safe to run more than once.

create or replace function public.room_file_delete(p_file uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  f public.room_files;
  s public.sprints;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into f from public.room_files where id = p_file;
  if not found then raise exception 'file_not_found'; end if;
  select * into s from public.sprints where id = f.sprint_id;
  if not (auth.uid() = any (s.members)) then raise exception 'not_a_member'; end if;
  if s.status in ('review', 'closed') then raise exception 'room_read_only'; end if;

  delete from public.room_files where id = p_file;
  -- The client removes the storage object with this path (storage policy: members may delete).
  return jsonb_build_object('id', p_file, 'path', f.path);
end;
$$;

revoke all on function public.room_file_delete(uuid) from public;
grant execute on function public.room_file_delete(uuid) to authenticated;
