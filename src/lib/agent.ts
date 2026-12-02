import { supabase } from './supabase'
import { normalizeProfile, type Profile } from './profile'
import type { ProfileDraft } from '../../shared/profile-schema'

export type AgentErrorCode =
  | 'ai_not_configured'
  | 'ai_rate_limited'
  | 'unauthorized'
  | 'rate_limited'
  | 'invalid_input'
  | 'confirmation_expired'
  | 'agent_failed'
  | 'network'

export class AgentError extends Error {
  constructor(readonly code: AgentErrorCode) {
    super(code)
    this.name = 'AgentError'
  }
}

export interface PendingConfirmation {
  token: string
  action: 'save_profile'
  draft: ProfileDraft
}

export interface AssistantReply {
  thread_id: string
  reply: string
  draft: ProfileDraft
  validation: { ok: boolean; errors: Record<string, string>; missing: string[] }
  pending: PendingConfirmation | null
}

async function post<T>(path: string, body: unknown): Promise<T> {
  if (!supabase) throw new AgentError('unauthorized')
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new AgentError('unauthorized')

  let response: Response
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  } catch {
    throw new AgentError('network')
  }

  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string }
    throw new AgentError((payload.error as AgentErrorCode | undefined) ?? 'agent_failed')
  }
  return (await response.json()) as T
}

export function askProfileAssistant(input: {
  message: string
  cvText?: string
  draft: ProfileDraft
  threadId?: string | null
}): Promise<AssistantReply> {
  return post<AssistantReply>('/api/agents/profile-assistant', {
    message: input.message,
    cv_text: input.cvText ?? '',
    draft: input.draft,
    thread_id: input.threadId ?? null,
  })
}

export async function confirmProfileSave(token: string): Promise<Profile> {
  const result = await post<{ ok: boolean; profile: Record<string, unknown> }>(
    '/api/agents/confirm',
    { token },
  )
  return normalizeProfile(result.profile)
}

export async function deleteAccount(): Promise<void> {
  await post<{ ok: boolean }>('/api/account/delete', {})
}
