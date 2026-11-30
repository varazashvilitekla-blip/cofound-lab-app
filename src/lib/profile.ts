import { supabase } from './supabase'
import { draftToProfileRow, normalizeDraft, type ProfileDraft } from '../../shared/profile-schema'

export interface EmailPrefs {
  match: boolean
  message: boolean
  reminders: boolean
}

export interface ProfileMetrics {
  sprints?: number
  tasks_done?: number
  completion?: number
  on_time?: number
}

export interface Profile extends ProfileDraft {
  id: string
  is_complete: boolean
  is_paused: boolean
  is_hidden: boolean
  is_admin: boolean
  show_traits: boolean
  ai_summary: string | null
  metrics: ProfileMetrics
  email_prefs: EmailPrefs
  created_at: string
}

export const PROFILE_COLUMNS =
  'id, name, email, photo_url, role, skills, looking_for, goal, hours, city, languages, bio, interests, linkedin, portfolio, is_complete, is_paused, is_hidden, is_admin, show_traits, ai_summary, metrics, email_prefs, created_at'

function normalizePrefs(raw: unknown): EmailPrefs {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    match: source.match !== false,
    message: source.message !== false,
    reminders: source.reminders !== false,
  }
}

export function normalizeProfile(row: Record<string, unknown>): Profile {
  const draft = normalizeDraft(row)
  return {
    ...draft,
    id: typeof row.id === 'string' ? row.id : '',
    is_complete: row.is_complete === true,
    is_paused: row.is_paused === true,
    is_hidden: row.is_hidden === true,
    is_admin: row.is_admin === true,
    show_traits: row.show_traits !== false,
    ai_summary: typeof row.ai_summary === 'string' ? row.ai_summary : null,
    metrics: (row.metrics && typeof row.metrics === 'object' ? row.metrics : {}) as ProfileMetrics,
    email_prefs: normalizePrefs(row.email_prefs),
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
  }
}

export async function fetchProfile(userId: string): Promise<Profile | null> {
  if (!supabase) throw new Error('supabase_not_configured')
  const { data, error } = await supabase
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data ? normalizeProfile(data as Record<string, unknown>) : null
}

export async function saveProfile(
  userId: string,
  draft: ProfileDraft,
  email: string,
): Promise<Profile> {
  if (!supabase) throw new Error('supabase_not_configured')
  const row = { ...draftToProfileRow(draft, userId, email), is_complete: true }
  const { data, error } = await supabase
    .from('profiles')
    .upsert(row, { onConflict: 'id' })
    .select(PROFILE_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return normalizeProfile(data as Record<string, unknown>)
}

export async function patchProfile(
  userId: string,
  patch: Record<string, unknown>,
): Promise<Profile> {
  if (!supabase) throw new Error('supabase_not_configured')
  const { data, error } = await supabase
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select(PROFILE_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return normalizeProfile(data as Record<string, unknown>)
}

const AVATAR_BUCKET = 'avatars'
const MAX_AVATAR_BYTES = 5 * 1024 * 1024
const ALLOWED_AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp']

/** Uploads to `avatars/<userId>/...` (RLS: owner only) and returns the public URL. */
export async function uploadAvatar(userId: string, file: File): Promise<string> {
  if (!supabase) throw new Error('supabase_not_configured')
  if (!ALLOWED_AVATAR_TYPES.includes(file.type)) throw new Error('avatar_type')
  if (file.size > MAX_AVATAR_BYTES) throw new Error('avatar_too_large')

  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
  const path = `${userId}/avatar-${Date.now()}.${ext}`
  const { error } = await supabase.storage.from(AVATAR_BUCKET).upload(path, file, {
    upsert: true,
    contentType: file.type,
    cacheControl: '3600',
  })
  if (error) throw new Error(error.message)

  const { data } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path)
  return data.publicUrl
}
