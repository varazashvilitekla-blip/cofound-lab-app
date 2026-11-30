import { supabase } from './supabase'
import { normalizeProfile, type Profile } from './profile'

/**
 * Discover deck, swipes and safety actions.
 *
 * All of it goes through security-definer RPCs from migration 0005, so the
 * browser never reads another user's row directly and match creation cannot be
 * forged from the client.
 */

export interface DiscoverFilters {
  roles: string[]
  skills: string[]
  city: string
  remote: boolean
  hours: string[]
  goal: string
}

export const EMPTY_FILTERS: DiscoverFilters = {
  roles: [],
  skills: [],
  city: '',
  remote: false,
  hours: [],
  goal: '',
}

function stringArray(value: unknown, limit = 12): string[] {
  const source = Array.isArray(value) ? value : []
  const out: string[] = []
  for (const item of source) {
    if (typeof item !== 'string') continue
    const clean = item.trim()
    if (clean && !out.includes(clean)) out.push(clean)
    if (out.length >= limit) break
  }
  return out
}

export function normalizeFilters(raw: unknown): DiscoverFilters {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    roles: stringArray(source.roles),
    skills: stringArray(source.skills),
    city: typeof source.city === 'string' ? source.city.trim().slice(0, 80) : '',
    remote: source.remote === true,
    hours: stringArray(source.hours, 3),
    goal: typeof source.goal === 'string' ? source.goal.trim() : '',
  }
}

export function hasActiveFilters(filters: DiscoverFilters): boolean {
  return (
    filters.roles.length > 0 ||
    filters.skills.length > 0 ||
    filters.city.length > 0 ||
    filters.remote ||
    filters.hours.length > 0 ||
    filters.goal.length > 0
  )
}

export function activeFilterCount(filters: DiscoverFilters): number {
  return (
    (filters.roles.length > 0 ? 1 : 0) +
    (filters.skills.length > 0 ? 1 : 0) +
    (filters.city.length > 0 && !filters.remote ? 1 : 0) +
    (filters.remote ? 1 : 0) +
    (filters.hours.length > 0 ? 1 : 0) +
    (filters.goal.length > 0 ? 1 : 0)
  )
}

export const DECK_PAGE_SIZE = 12

export async function fetchDeck(
  filters: DiscoverFilters,
  offset = 0,
  limit = DECK_PAGE_SIZE,
): Promise<Profile[]> {
  if (!supabase) throw new Error('supabase_not_configured')
  const { data, error } = await supabase.rpc('discover_deck', {
    p_filters: filters,
    p_limit: limit,
    p_offset: offset,
  })
  if (error) throw new Error(error.message)
  const rows = Array.isArray(data) ? data : []
  return rows.map((row) => normalizeProfile(row as Record<string, unknown>))
}

export type SwipeAction = 'like' | 'pass' | 'super'

export interface SwipeOutcome {
  matched: boolean
  matchId: string | null
  /** True when the like/super became a pending invitation for the other side. */
  invited: boolean
  inviteId: string | null
  other: Profile | null
}

export async function swipeProfile(
  target: string,
  action: SwipeAction,
  note?: string,
): Promise<SwipeOutcome> {
  if (!supabase) throw new Error('supabase_not_configured')
  const { data, error } = await supabase.rpc('swipe_profile', {
    p_target: target,
    p_action: action,
    p_note: note ?? null,
  })
  if (error) throw new Error(error.message)

  const payload = (data ?? {}) as Record<string, unknown>
  const other = payload.other && typeof payload.other === 'object'
    ? normalizeProfile(payload.other as Record<string, unknown>)
    : null

  return {
    matched: payload.matched === true,
    matchId: typeof payload.match_id === 'string' ? payload.match_id : null,
    invited: payload.invited === true,
    inviteId: typeof payload.invite_id === 'string' ? payload.invite_id : null,
    other,
  }
}

export async function undoProfile(target: string): Promise<boolean> {
  if (!supabase) throw new Error('supabase_not_configured')
  const { data, error } = await supabase.rpc('undo_swipe', { p_target: target })
  if (error) throw new Error(error.message)
  return Boolean(data && (data as Record<string, unknown>).undone)
}

/** Persists the filter choice on the profile so Discover reopens the same way. */
export async function saveFilters(userId: string, filters: DiscoverFilters): Promise<void> {
  if (!supabase) throw new Error('supabase_not_configured')
  const { error } = await supabase.from('profiles').update({ filters }).eq('id', userId)
  if (error) throw new Error(error.message)
}

export async function reportUser(
  target: string,
  reason: string,
  messageId?: string,
): Promise<void> {
  if (!supabase) throw new Error('supabase_not_configured')
  const { error } = await supabase.rpc('report_user', {
    p_target: target,
    p_reason: reason,
    p_message_id: messageId ?? null,
  })
  if (error) throw new Error(error.message)
}

export async function blockUser(target: string): Promise<void> {
  if (!supabase) throw new Error('supabase_not_configured')
  const { error } = await supabase.rpc('block_user', { p_target: target })
  if (error) throw new Error(error.message)
}
