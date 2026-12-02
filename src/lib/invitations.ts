import { supabase } from './supabase'
import { normalizeProfile, type Profile } from './profile'

/**
 * Invitations (migration 0009).
 *
 * A right swipe or a super swipe is a delivered invitation: the invitee sees it
 * in the Matches tab and can accept (match) or decline (silent, no match). All
 * state changes go through security-definer RPCs; the browser never writes a
 * swipe row directly.
 */

export interface Invitation {
  inviteId: string
  action: 'like' | 'super'
  note: string | null
  createdAt: string
  expiresAt: string
  other: Profile
}

function normalizeInvitation(row: unknown): Invitation | null {
  if (!row || typeof row !== 'object') return null
  const source = row as Record<string, unknown>
  const inviteId = typeof source.invite_id === 'string' ? source.invite_id : ''
  if (!inviteId || !source.other) return null
  return {
    inviteId,
    action: source.action === 'super' ? 'super' : 'like',
    note: typeof source.note === 'string' && source.note.trim() ? source.note : null,
    createdAt: typeof source.created_at === 'string' ? source.created_at : '',
    expiresAt: typeof source.expires_at === 'string' ? source.expires_at : '',
    other: normalizeProfile(source.other as Record<string, unknown>),
  }
}

async function listInvitations(rpc: 'my_invitations' | 'my_sent_invitations'): Promise<Invitation[]> {
  if (!supabase) throw new Error('supabase_not_configured')
  const { data, error } = await supabase.rpc(rpc)
  if (error) throw new Error(error.message)
  const rows = Array.isArray(data) ? data : []
  return rows
    .map((row) => normalizeInvitation(row))
    .filter((row): row is Invitation => row !== null)
}

export function fetchIncomingInvitations(): Promise<Invitation[]> {
  return listInvitations('my_invitations')
}

export function fetchSentInvitations(): Promise<Invitation[]> {
  return listInvitations('my_sent_invitations')
}

export interface InvitationOutcome {
  matched: boolean
  declined: boolean
  matchId: string | null
  other: Profile | null
}

export async function respondInvitation(
  inviteId: string,
  accept: boolean,
): Promise<InvitationOutcome> {
  if (!supabase) throw new Error('supabase_not_configured')
  const { data, error } = await supabase.rpc('respond_invitation', {
    p_invite: inviteId,
    p_accept: accept,
  })
  if (error) throw new Error(error.message)

  const payload = (data ?? {}) as Record<string, unknown>
  return {
    matched: payload.matched === true,
    declined: payload.declined === true,
    matchId: typeof payload.match_id === 'string' ? payload.match_id : null,
    other: payload.other && typeof payload.other === 'object'
      ? normalizeProfile(payload.other as Record<string, unknown>)
      : null,
  }
}

/**
 * Fires when the invitee has an open invitation: realtime insert on
 * notifications (RLS limits the stream to the caller's own rows).
 */
export function subscribeToInvitations(onChange: () => void): () => void {
  if (!supabase) return () => {}
  const channel = supabase
    .channel(`invitations:new:${crypto.randomUUID()}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'notifications' },
      (payload) => {
        const row = payload.new as { type?: string } | null
        if (row?.type === 'invite_received' || row?.type === 'match') onChange()
      },
    )
    .subscribe()

  return () => {
    void supabase?.removeChannel(channel)
  }
}

/** Bearer token for the server email routes (they run as the caller). */
async function authToken(): Promise<string | null> {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
}

async function post(path: string, body: Record<string, unknown>): Promise<void> {
  const token = await authToken()
  if (!token) return
  try {
    await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  } catch {
    // Email delivery is best effort: the in-app invitation already exists.
  }
}

/** Tells the server to email the invitee. Never blocks the swipe. */
export function notifyInviteDelivered(inviteId: string): Promise<void> {
  return post('/api/invitations/notify', { invite_id: inviteId })
}

/** Tells the server to email the inviter that their invitation was accepted. */
export function notifyInviteAccepted(inviteId: string): Promise<void> {
  return post('/api/invitations/accepted', { invite_id: inviteId })
}
