import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from './supabase'

/** Phase 5: reviews, joint decision, collaboration history, notifications. */
const db = supabase as SupabaseClient

export type ReviewErrorCode =
  | 'unauthorized'
  | 'not_a_member'
  | 'review_not_open'
  | 'review_exists'
  | 'reviews_locked'
  | 'decision_closed'
  | 'comment_exists'
  | 'invalid_input'
  | 'not_available'
  | 'load_failed'
  | 'save_failed'

export class ReviewError extends Error {
  constructor(readonly code: ReviewErrorCode) {
    super(code)
    this.name = 'ReviewError'
  }
}

function raise(error: { message?: string } | null, fallback: ReviewErrorCode): never {
  const message = error?.message ?? ''
  if (message.includes('not_authenticated')) throw new ReviewError('unauthorized')
  if (message.includes('not_a_member')) throw new ReviewError('not_a_member')
  if (message.includes('review_not_open')) throw new ReviewError('review_not_open')
  if (message.includes('review_exists')) throw new ReviewError('review_exists')
  if (message.includes('reviews_locked')) throw new ReviewError('reviews_locked')
  if (message.includes('decision_closed')) throw new ReviewError('decision_closed')
  if (message.includes('comment_exists')) throw new ReviewError('comment_exists')
  if (message.includes('not_available')) throw new ReviewError('not_available')
  if (message.includes('invalid')) throw new ReviewError('invalid_input')
  throw new ReviewError(fallback)
}

export interface ReviewTeammate {
  id: string
  name: string
  role: string | null
  photo_url: string | null
  submitted: boolean
}

export interface ReceivedReview {
  id: string
  q1: number
  q2: number
  q3: number
  q4: number | null
  q5: number
  q6: number
  q7: boolean
  q8: string | null
  created_at: string
  comment: { id: string; body: string } | null
}

export interface DecisionState {
  mine: boolean | null
  decided: number
  total: number
  both: boolean
  all_yes: boolean
  match_status: string | null
}

export interface ReviewState {
  sprint_id: string
  sprint_name: string
  end_date: string | null
  status: string
  phase_open: boolean
  unlocked: boolean
  unlock_at: string | null
  submitted_count: number
  total: number
  my_submitted: boolean
  teammates: ReviewTeammate[]
  received: ReceivedReview[]
  decision: DecisionState
}

export interface ReviewAnswers {
  q1: number
  q2: number
  q3: number
  q4: number | null
  q5: number
  q6: number
  q7: boolean
  q8: string
}

export async function fetchReviewState(sprintId: string): Promise<ReviewState> {
  const { data, error } = await db.rpc('review_state', { p_sprint: sprintId })
  if (error) raise(error, 'load_failed')
  return data as ReviewState
}

export async function submitReview(
  sprintId: string,
  reviewee: string,
  answers: ReviewAnswers,
): Promise<{ unlocked: boolean }> {
  const { data, error } = await db.rpc('submit_review', {
    p_sprint: sprintId,
    p_reviewee: reviewee,
    p_q1: answers.q1,
    p_q2: answers.q2,
    p_q3: answers.q3,
    p_q4: answers.q4,
    p_q5: answers.q5,
    p_q6: answers.q6,
    p_q7: answers.q7,
    p_q8: answers.q8,
  })
  if (error) raise(error, 'save_failed')
  return { unlocked: Boolean((data as { unlocked?: boolean } | null)?.unlocked) }
}

export async function replyToReview(reviewId: string, body: string): Promise<void> {
  const { error } = await db.rpc('add_review_comment', { p_review: reviewId, p_body: body })
  if (error) raise(error, 'save_failed')
}

export async function submitDecision(
  sprintId: string,
  value: boolean,
): Promise<{ both: boolean; all_yes: boolean; match_status: string }> {
  const { data, error } = await db.rpc('submit_decision', { p_sprint: sprintId, p_continue: value })
  if (error) raise(error, 'save_failed')
  return data as { both: boolean; all_yes: boolean; match_status: string }
}

/* --------------------------- profile history --------------------------- */

export interface HistoryEntry {
  sprint_id: string
  name: string
  start_date: string | null
  end_date: string | null
  tasks_done: number
  tasks_total: number
  partner_name: string | null
  partner_role: string | null
  outcome: string | null
  reviews_unlocked: boolean
}

export interface ProfileHistory {
  user_id: string
  is_self: boolean
  show_traits: boolean
  metrics: {
    sprints?: number
    tasks_done?: number
    completion?: number
    on_time?: number | null
    on_time_after_stress?: number | null
    reviews_received?: number
    full_analysis?: boolean
    traits?: { key: string; label: string; value: number | null; level: string | null }[]
  }
  ai_summary: string | null
  history: HistoryEntry[]
}

export async function fetchProfileHistory(userId: string): Promise<ProfileHistory> {
  const { data, error } = await db.rpc('profile_history', { p_user: userId })
  if (error) raise(error, 'load_failed')
  return data as ProfileHistory
}

/* ---------------------------- notifications ---------------------------- */

export interface AppNotification {
  id: string
  type: string
  payload: Record<string, unknown> | null
  read_at: string | null
  created_at: string
}

export async function fetchNotifications(): Promise<AppNotification[]> {
  const { data, error } = await db
    .from('notifications')
    .select('id, type, payload, read_at, created_at')
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) throw new ReviewError('load_failed')
  return (data ?? []) as AppNotification[]
}

export async function markAllNotificationsRead(): Promise<void> {
  const { error } = await db
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .is('read_at', null)
  if (error) throw new ReviewError('save_failed')
}
