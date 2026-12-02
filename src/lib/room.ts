import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from './supabase'

/** Room screens only render when Supabase is configured, so bind once. */
const db = supabase as SupabaseClient

/** Phase 4: trial project rooms (SPEC §7) — reads and writes go through RPCs/RLS. */

export type TaskStatus = 'todo' | 'doing' | 'done'
// Mirrors the sprints.status check constraint (0002).
export type RoomStatus = 'planning' | 'active' | 'review' | 'closed'

export interface TaskComment {
  id: string
  body: string
  author: string
  created_at: string
}

export interface RoomTask {
  id: string
  title: string
  instruction: string | null
  owner: string | null
  status: TaskStatus
  due_date: string | null
  hours: number | null
  done_at: string | null
  position: number | null
  comments: TaskComment[]
}

export interface RoomFile {
  id: string
  name: string
  path: string
  size: number | null
  is_result: boolean
  uploader: string | null
  created_at: string
}

export interface RoomMember {
  id: string
  name: string
  role: string | null
  photo_url: string | null
  skills: string[] | null
  hours: string | null
}

export interface RoomProgress {
  total: number
  done: number
  doing: number
  overdue: number
}

export interface PlanTaskDraft {
  title: string
  instruction: string
  owner: string
  due_date: string
  hours: number
  position?: number
}

export interface SprintPlan {
  name: string
  goal: string
  tasks: PlanTaskDraft[]
}

export interface RoomDetail {
  id: string
  matchId: string
  name: string
  goal: string | null
  status: RoomStatus
  startDate: string
  endDate: string
  stressDate: string | null
  stressMoment: string | null
  daysLeft: number
  stressActive: boolean
  plan: SprintPlan | null
  planConfirmed: string[]
  myPlanConfirmed: boolean
  finishedBy: string[]
  myFinished: boolean
  readOnly: boolean
  members: RoomMember[]
  tasks: RoomTask[]
  files: RoomFile[]
  progress: RoomProgress
}

export interface RoomInvite {
  id: string
  matchId: string
  fromUser: string
  fromName: string
  /** true when the current user sent this invitation */
  outgoing: boolean
  area: string | null
  days: number
  startDate: string | null
  status: 'pending' | 'accepted' | 'declined' | 'expired'
  createdAt: string
  expiresAt: string | null
}

export interface RoomSummary {
  id: string
  matchId: string
  name: string
  status: RoomStatus
  startDate: string | null
  endDate: string | null
  daysLeft: number
  total: number
  done: number
  stressActive: boolean
  lastAt: string | null
}

export class RoomError extends Error {
  constructor(readonly code: string) {
    super(code)
    this.name = 'RoomError'
  }
}

function fail(error: { message?: string } | null, fallback: string): never {
  const message = error?.message ?? ''
  if (message.includes('not_a_member')) throw new RoomError('not_a_member')
  if (message.includes('not_authenticated')) throw new RoomError('unauthorized')
  if (message.includes('not_planning')) throw new RoomError('room_not_planning')
  if (message.includes('idea')) throw new RoomError('idea_limit_reached')
  for (const code of ['not_uploader', 'room_read_only', 'file_not_found', 'room_exists', 'invite_pending', 'invalid_days', 'start_in_past', 'start_too_far', 'blocked', 'match_not_active', 'match_not_found']) {
    if (message.includes(code)) throw new RoomError(code)
  }
  throw new RoomError(fallback)
}

function num(value: unknown): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function mapDetail(raw: unknown): RoomDetail {
  const room = (raw ?? {}) as Record<string, unknown>
  const progress = (room.progress ?? {}) as Record<string, unknown>
  return {
    id: str(room.id),
    matchId: str(room.match_id),
    name: str(room.name) || 'საცდელი პროექტი',
    goal: typeof room.goal === 'string' ? room.goal : null,
    status: (str(room.status) || 'planning') as RoomStatus,
    startDate: str(room.start_date),
    endDate: str(room.end_date),
    stressDate: typeof room.stress_date === 'string' ? room.stress_date : null,
    stressMoment: typeof room.stress_moment === 'string' ? room.stress_moment : null,
    daysLeft: num(room.days_left),
    stressActive: Boolean(room.stress_active),
    plan: (room.plan ?? null) as SprintPlan | null,
    planConfirmed: Array.isArray(room.plan_confirmed) ? (room.plan_confirmed as string[]) : [],
    myPlanConfirmed: Boolean(room.my_plan_confirmed),
    finishedBy: Array.isArray(room.finished_by) ? (room.finished_by as string[]) : [],
    myFinished: Boolean(room.my_finished),
    readOnly: Boolean(room.read_only),
    members: Array.isArray(room.members) ? (room.members as RoomMember[]) : [],
    tasks: (Array.isArray(room.tasks) ? (room.tasks as RoomTask[]) : []).map((task) => ({
      ...task,
      status: (task.status ?? 'todo') as TaskStatus,
      comments: Array.isArray(task.comments) ? task.comments : [],
    })),
    files: Array.isArray(room.files) ? (room.files as RoomFile[]) : [],
    progress: {
      total: num(progress.total),
      done: num(progress.done),
      doing: num(progress.doing),
      overdue: num(progress.overdue),
    },
  }
}

export async function fetchRoom(sprintId: string): Promise<RoomDetail> {
  const { data, error } = await db.rpc('room_detail', { p_sprint: sprintId })
  if (error) fail(error, 'room_unavailable')
  const detail = mapDetail(data)
  if (!detail.id) throw new RoomError('room_unavailable')
  return detail
}

export async function fetchRooms(): Promise<RoomSummary[]> {
  const { data, error } = await db.rpc('my_rooms')
  if (error) fail(error, 'rooms_unavailable')
  return (Array.isArray(data) ? data : []).map((row) => {
    const item = row as Record<string, unknown>
    return {
      id: str(item.id),
      matchId: str(item.match_id),
      name: str(item.name) || 'საცდელი პროექტი',
      status: (str(item.status) || 'planning') as RoomStatus,
      startDate: typeof item.start_date === 'string' ? item.start_date : null,
      endDate: typeof item.end_date === 'string' ? item.end_date : null,
      daysLeft: num(item.days_left),
      total: num(item.total),
      done: num(item.done),
      stressActive: Boolean(item.stress_active),
      lastAt: typeof item.last_msg === 'string' ? item.last_msg : null,
    }
  })
}

export async function fetchInvites(): Promise<RoomInvite[]> {
  const { data, error } = await db.rpc('my_room_invites')
  if (error) fail(error, 'invites_unavailable')
  return (Array.isArray(data) ? data : []).map((row) => {
    const item = row as Record<string, unknown>
    return {
      id: str(item.id),
      matchId: str(item.match_id),
      fromUser: str(item.from_user),
      fromName: str(item.from_name) || 'წევრი',
      outgoing: Boolean(item.outgoing),
      area: typeof item.area === 'string' ? item.area : null,
      days: num(item.days) || 7,
      startDate: typeof item.start_date === 'string' ? item.start_date : null,
      status: (str(item.status) || 'pending') as RoomInvite['status'],
      createdAt: str(item.created_at),
      expiresAt: typeof item.expires_at === 'string' ? item.expires_at : null,
    }
  })
}

export async function createInvite(input: {
  matchId: string
  area?: string
  days: number
  startDate?: string | null
}): Promise<string> {
  const { data, error } = await db.rpc('room_invite_create', {
    p_match: input.matchId,
    p_area: input.area?.trim() ? input.area.trim().slice(0, 80) : null,
    p_days: input.days,
    p_start: input.startDate || null,
  })
  if (error) fail(error, 'invite_failed')
  const raw = (data ?? {}) as Record<string, unknown>
  return str(raw.id ?? data)
}

export async function respondInvite(inviteId: string, accept: boolean): Promise<void> {
  const { error } = await db.rpc('room_invite_respond', {
    p_invite: inviteId,
    p_accept: accept,
  })
  if (error) fail(error, 'invite_response_failed')
}

export async function confirmPlan(sprintId: string): Promise<void> {
  const { error } = await db.rpc('room_plan_confirm_self', { p_sprint: sprintId })
  if (error) fail(error, 'confirm_failed')
}

export async function finishRoom(sprintId: string): Promise<void> {
  const { error } = await db.rpc('room_finish', { p_sprint: sprintId })
  if (error) fail(error, 'finish_failed')
}

export async function addTask(input: {
  sprintId: string
  title: string
  instruction?: string
  due?: string | null
  hours?: number | null
}): Promise<void> {
  const { error } = await db.rpc('room_task_add', {
    p_sprint: input.sprintId,
    p_title: input.title.trim().slice(0, 160),
    p_instruction: input.instruction?.trim() ? input.instruction.trim().slice(0, 1200) : null,
    p_due: input.due || null,
    p_hours: input.hours ?? null,
  })
  if (error) fail(error, 'task_failed')
}

export async function updateTask(
  taskId: string,
  patch: {
    status?: TaskStatus
    title?: string
    instruction?: string
    owner?: string
    due?: string | null
  },
): Promise<void> {
  const { error } = await db.rpc('room_task_update', {
    p_task: taskId,
    p_status: patch.status ?? null,
    p_title: patch.title?.trim() ? patch.title.trim().slice(0, 160) : null,
    p_instruction: patch.instruction?.trim() ? patch.instruction.trim().slice(0, 1200) : null,
    p_owner: patch.owner || null,
    p_due: patch.due || null,
  })
  if (error) fail(error, 'task_failed')
}

export async function commentTask(taskId: string, body: string): Promise<void> {
  const { error } = await db.rpc('room_task_comment', {
    p_task: taskId,
    p_body: body.trim().slice(0, 2000),
  })
  if (error) fail(error, 'comment_failed')
}

/** Upload to the private room-files bucket, then register the row. */
export async function uploadRoomFile(sprintId: string, file: File): Promise<void> {
  const safeName = file.name.replace(/[^\w.\-]+/g, '_').slice(0, 80) || 'file'
  const path = `${sprintId}/${Date.now()}-${safeName}`
  const { error: uploadError } = await db.storage
    .from('room-files')
    .upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false })
  if (uploadError) {
    console.warn('[room-files upload]', uploadError.message)
    throw new RoomError(/exceed|too large|size/i.test(uploadError.message) ? 'file_too_large' : 'upload_failed')
  }

  const { error } = await db.rpc('room_file_add', {
    p_sprint: sprintId,
    p_path: path,
    p_name: file.name.slice(0, 160),
    p_size: file.size,
  })
  if (error) {
    // Do not leave an unregistered object behind in storage.
    await db.storage.from('room-files').remove([path]).catch(() => undefined)
    console.warn('[room_file_add]', error.message)
    fail(error, 'file_failed')
  }
}

/** Delete a file the current user uploaded: the row first, then the storage object. */
export async function deleteRoomFile(fileId: string): Promise<void> {
  const { data, error } = await db.rpc('room_file_delete', { p_file: fileId })
  if (error) fail(error, 'file_delete_failed')
  const path = (data as { path?: unknown } | null)?.path
  if (typeof path === 'string') await db.storage.from('room-files').remove([path])
}

export async function markFileResult(fileId: string, isResult: boolean): Promise<void> {
  const { error } = await db.rpc('room_file_set_result', {
    p_file: fileId,
    p_result: isResult,
  })
  if (error) fail(error, 'file_failed')
}

export async function fileLink(path: string): Promise<string | null> {
  const { data, error } = await db.storage.from('room-files').createSignedUrl(path, 60 * 60)
  if (error || !data?.signedUrl) return null
  return data.signedUrl
}

/* ------------------------------- room chat -------------------------------- */

export interface RoomMessage {
  id: string
  sprintId: string
  sender: string
  body: string
  createdAt: string
}

export async function fetchRoomMessages(sprintId: string): Promise<RoomMessage[]> {
  const { data, error } = await db
    .from('room_messages')
    .select('id, sprint_id, sender, body, created_at')
    .eq('sprint_id', sprintId)
    .order('created_at', { ascending: true })
    .limit(200)
  if (error) throw new RoomError('messages_unavailable')
  return (Array.isArray(data) ? data : []).map((row) => ({
    id: String(row.id),
    sprintId: String(row.sprint_id),
    sender: String(row.sender),
    body: String(row.body),
    createdAt: String(row.created_at),
  }))
}

export async function sendRoomMessage(sprintId: string, sender: string, body: string): Promise<void> {
  const { error } = await db
    .from('room_messages')
    .insert({ sprint_id: sprintId, sender, body: body.trim().slice(0, 2000) })
  if (error) throw new RoomError('send_failed')
}

/** Realtime: any change in the room (chat, tasks, files) triggers a refetch. */
export function subscribeRoom(sprintId: string, onChange: () => void): () => void {
  const channel = db
    .channel(`room:${sprintId}:${crypto.randomUUID()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'room_messages', filter: `sprint_id=eq.${sprintId}` },
      onChange,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'tasks', filter: `sprint_id=eq.${sprintId}` },
      onChange,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'room_files', filter: `sprint_id=eq.${sprintId}` },
      onChange,
    )
    .subscribe()

  return () => {
    void db.removeChannel(channel)
  }
}
