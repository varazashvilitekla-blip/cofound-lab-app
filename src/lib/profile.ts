import { supabase } from './supabase'
import { draftToProfileRow, normalizeDraft, type ProfileDraft } from '../../shared/profile-schema'
import { displayName } from './format'

export interface EmailPrefs {
  match: boolean
  message: boolean
  reminders: boolean
}

export interface ProfileTrait {
  key: string
  label: string
  value: number | null
  level: string | null
}

export interface ProfileMetrics {
  sprints?: number
  sprints_weighted?: number
  tasks_taken?: number
  tasks_done?: number
  completion?: number
  on_time?: number | null
  on_time_after_stress?: number | null
  continue_yes?: number
  reviews_received?: number
  full_analysis?: boolean
  traits?: ProfileTrait[]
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
  /** Saved discover filters (shape validated in lib/discover.ts). */
  filters: Record<string, unknown>
  created_at: string
}

export const PROFILE_COLUMNS =
  'id, name, email, photo_url, role, skills, looking_for, goal, hours, city, languages, bio, interests, linkedin, portfolio, is_complete, is_paused, is_hidden, is_admin, show_traits, ai_summary, metrics, email_prefs, filters, created_at'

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
    // Display names consistently ("tekla varazashvili" -> "Tekla Varazashvili").
    name: displayName(draft.name),
    id: typeof row.id === 'string' ? row.id : '',
    is_complete: row.is_complete === true,
    is_paused: row.is_paused === true,
    is_hidden: row.is_hidden === true,
    is_admin: row.is_admin === true,
    show_traits: row.show_traits !== false,
    ai_summary: typeof row.ai_summary === 'string' ? row.ai_summary : null,
    metrics: (row.metrics && typeof row.metrics === 'object' ? row.metrics : {}) as ProfileMetrics,
    email_prefs: normalizePrefs(row.email_prefs),
    filters: (row.filters && typeof row.filters === 'object'
      ? (row.filters as Record<string, unknown>)
      : {}),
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

  // Upsert keyed on auth.uid() inside the database (migration 0004): the id is
  // never trusted from the client and a missing profiles row — an account
  // created before the signup trigger existed — is created instead of failing.
  const { data, error } = await supabase.rpc('save_my_profile', { payload: row })
  if (!error) {
    const saved = Array.isArray(data) ? data[0] : data
    if (saved) return normalizeProfile(saved as Record<string, unknown>)
  } else if (!/does not exist|schema cache|could not find/i.test(error.message)) {
    throw new Error(error.message)
  }

  // Fallback while 0004 is not applied yet: an id-keyed upsert needs no row to
  // update, so it works for accounts without a profile too.
  const { data: fallback, error: upsertError } = await supabase
    .from('profiles')
    .upsert(row, { onConflict: 'id' })
    .select(PROFILE_COLUMNS)
    .single()
  if (upsertError) throw new Error(upsertError.message)
  return normalizeProfile(fallback as Record<string, unknown>)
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
const MAX_SOURCE_BYTES = 25 * 1024 * 1024
const AVATAR_SIDE = 800

/**
 * Phone photos are often 5–15 MB (or HEIC), above the bucket's 5 MB / jpeg-png-webp limits.
 * Decode in the browser, scale to 800 px and re-encode as JPEG (~100–200 KB).
 */
async function toAvatarJpeg(file: File): Promise<Blob> {
  if (file.type && !file.type.startsWith('image/')) throw new Error('avatar_type')
  if (file.size > MAX_SOURCE_BYTES) throw new Error('avatar_too_large')
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('avatar_type')
  }
  const scale = Math.min(1, AVATAR_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('avatar_type')
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  if (!blob) throw new Error('avatar_type')
  return blob
}

/** Uploads to `avatars/<userId>/...` (RLS: owner only) and returns the public URL. */
export async function uploadAvatar(userId: string, file: File): Promise<string> {
  if (!supabase) throw new Error('supabase_not_configured')
  const image = await toAvatarJpeg(file)
  const path = `${userId}/avatar-${Date.now()}.jpg`
  // No upsert: every path is new, and upsert would also need a SELECT policy the bucket doesn't have.
  const { error } = await supabase.storage.from(AVATAR_BUCKET).upload(path, image, {
    contentType: 'image/jpeg',
    cacheControl: '3600',
  })
  if (error) {
    console.error('avatar upload failed', error)
    throw new Error('avatar_upload_failed')
  }

  const { data } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path)
  return data.publicUrl
}
