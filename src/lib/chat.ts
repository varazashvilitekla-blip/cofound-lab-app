import { supabase } from './supabase'
import { normalizeProfile, type Profile } from './profile'

/** Matches and chat. Reads go through `my_matches()` (email-stripped rows). */

export interface ChatMessage {
  id: string
  matchId: string
  sender: string
  body: string
  createdAt: string
}

export type MatchStatus = 'active' | 'partnership' | 'ended'

export interface MatchSummary {
  matchId: string
  status: MatchStatus
  matchedAt: string
  other: Profile
  lastMessage: ChatMessage | null
  lastAt: string
  unread: number
}

function normalizeStatus(raw: unknown): MatchStatus {
  return raw === 'partnership' || raw === 'ended' ? raw : 'active'
}

function normalizeMessage(row: unknown): ChatMessage | null {
  if (!row || typeof row !== 'object') return null
  const source = row as Record<string, unknown>
  const id = typeof source.id === 'string' ? source.id : ''
  if (!id) return null
  return {
    id,
    matchId: typeof source.match_id === 'string' ? source.match_id : '',
    sender: typeof source.sender === 'string' ? source.sender : '',
    body: typeof source.body === 'string' ? source.body : '',
    createdAt: typeof source.created_at === 'string' ? source.created_at : '',
  }
}

export async function fetchMatches(): Promise<MatchSummary[]> {
  if (!supabase) throw new Error('supabase_not_configured')
  const { data, error } = await supabase.rpc('my_matches')
  if (error) throw new Error(error.message)

  const rows = Array.isArray(data) ? data : []
  const out: MatchSummary[] = []
  for (const row of rows) {
    const source = (row ?? {}) as Record<string, unknown>
    if (typeof source.match_id !== 'string' || !source.other) continue
    out.push({
      matchId: source.match_id,
      status: normalizeStatus(source.status),
      matchedAt: typeof source.matched_at === 'string' ? source.matched_at : '',
      other: normalizeProfile(source.other as Record<string, unknown>),
      lastMessage: normalizeMessage(source.last_message),
      lastAt: typeof source.last_at === 'string' ? source.last_at : '',
      unread: typeof source.unread === 'number' ? source.unread : 0,
    })
  }
  return out
}

export async function fetchMessages(matchId: string, limit = 200): Promise<ChatMessage[]> {
  if (!supabase) throw new Error('supabase_not_configured')
  const { data, error } = await supabase
    .from('messages')
    .select('id, match_id, sender, body, created_at')
    .eq('match_id', matchId)
    .order('created_at', { ascending: true })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data ?? [])
    .map((row) => normalizeMessage(row))
    .filter((row): row is ChatMessage => row !== null)
}

export async function sendMessage(
  matchId: string,
  senderId: string,
  body: string,
): Promise<ChatMessage> {
  if (!supabase) throw new Error('supabase_not_configured')
  const text = body.trim()
  if (!text) throw new Error('message_empty')

  const { data, error } = await supabase
    .from('messages')
    .insert({ id: crypto.randomUUID(), match_id: matchId, sender: senderId, body: text })
    .select('id, match_id, sender, body, created_at')
    .single()
  if (error) throw new Error(error.message)

  const message = normalizeMessage(data)
  if (!message) throw new Error('message_failed')
  return message
}

/**
 * Live inserts for one conversation. RLS still applies to the realtime stream,
 * so a user only receives messages from matches they belong to.
 */
export function subscribeToMessages(
  matchId: string | null,
  onInsert: (message: ChatMessage) => void,
): () => void {
  if (!supabase) return () => {}
  const channel = supabase.channel(`messages:${matchId ?? 'all'}:${crypto.randomUUID()}`)

  // One conversation, or every conversation the user may read (RLS applies to
  // the realtime stream, so an unfiltered subscription still only delivers
  // messages from matches the user belongs to).
  if (matchId) {
    channel.on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages', filter: `match_id=eq.${matchId}` },
      (payload) => {
        const message = normalizeMessage(payload.new)
        if (message) onInsert(message)
      },
    )
  } else {
    channel.on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages' },
      (payload) => {
        const message = normalizeMessage(payload.new)
        if (message) onInsert(message)
      },
    )
  }

  channel.subscribe()

  return () => {
    void supabase?.removeChannel(channel)
  }
}

/** Refreshes the match list when a new match is created while the app is open. */
export function subscribeToMatches(onChange: () => void): () => void {
  if (!supabase) return () => {}
  const channel = supabase
    .channel(`matches:new:${crypto.randomUUID()}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'matches' }, () => onChange())
    .subscribe()

  return () => {
    void supabase?.removeChannel(channel)
  }
}
