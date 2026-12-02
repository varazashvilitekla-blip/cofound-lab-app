/**
 * Agent 1 — Profile Assistant (SPEC §9).
 * Chat over Groq with tools; the only write path is the sensitive `save_profile`
 * tool, which returns a pending confirmation instead of saving. The client then
 * shows a confirm sheet and calls `confirmProfileSave` with the token.
 */
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  GOALS,
  HOURS,
  LANGUAGE_OPTIONS,
  MAX_CV_CHARS,
  MAX_SKILLS,
  MIN_SKILLS,
  ROLES,
  draftToProfileRow,
  normalizeDraft,
  validateDraft,
  type ProfileDraft,
} from '../../shared/profile-schema'
import { groqChat, type ChatMessage, type ToolCall, type ToolDefinition } from './groq'

const HISTORY_LIMIT = 16
const MAX_TOOL_STEPS = 6
const PENDING_TTL_MS = 15 * 60 * 1000

export interface AssistantUser {
  id: string
  email: string | null
}

export class AgentInputError extends Error {
  readonly status = 400
  constructor(message: string) {
    super(message)
    this.name = 'AgentInputError'
  }
}

interface PendingAction {
  token: string
  userId: string
  action: 'save_profile'
  draft: ProfileDraft
  createdAt: number
}

const pendingActions = new Map<string, PendingAction>()

function prunePending(now: number): void {
  for (const [token, action] of pendingActions) {
    if (now - action.createdAt > PENDING_TTL_MS) pendingActions.delete(token)
  }
}

function registerPending(userId: string, draft: ProfileDraft): PendingAction {
  const now = Date.now()
  prunePending(now)
  const action: PendingAction = {
    token: randomUUID(),
    userId,
    action: 'save_profile',
    draft,
    createdAt: now,
  }
  pendingActions.set(action.token, action)
  return action
}

/* --------------------------------- prompts -------------------------------- */

const STYLE_RULES = [
  'STYLE_RULES:',
  '- ქართულად, მეგობრულად, მოკლედ.',
  '- არასდროს გამოიგონო გამოცდილება, კომპანია, უნარი ან მიღწევა.',
  '- თუ რაღაც აკლია, ჰკითხე ან დატოვე ცარიელი.',
  '- სანამ შეავსებ, აჩვენე რას ცვლი.',
  '- არასდროს დაწერო პროფილის ტექსტი ინგლისურად, თუ მომხმარებელი არ ითხოვს.',
  '- თარიღები: დღეს არის {today}. ყოველი შეფასება ამ თარიღიდან ითვლება.',
].join('\n')

function systemPrompt(today: string): string {
  return [
    'You are "პროფილის ასისტენტი" for CoFound Lab — a Tinder-style co-founder matching app for Georgian builders.',
    'You fill the user profile from a CV text, LinkedIn About/Experience text or a short description.',
    '',
    'You cannot open links. If the user pastes a LinkedIn URL, ask them to paste the About and Experience text instead.',
    'Never invent employers, dates, skills, metrics or achievements. Only use what the user wrote.',
    'Write the bio in first person, max 300 characters, concrete and specific (what they build, what they are good at, what they want next).',
    'Skills must be short labels (e.g. "Figma", "React", "SEO", "B2B sales"), 3–10 of them.',
    'Always call validate_profile_draft before save_profile. save_profile is sensitive: it does NOT save, it returns pending_confirmation and the user must tap confirm.',
    'Reply in Georgian, short and friendly. Summarise the fields you propose in 2–4 lines. Do not dump JSON at the user.',
    '',
    `Allowed roles: ${ROLES.join(' | ')}`,
    `Allowed goals: ${GOALS.join(' | ')}`,
    `Allowed weekly hours: ${HOURS.join(' | ')}`,
    `Common languages: ${LANGUAGE_OPTIONS.join(', ')}`,
    '',
    STYLE_RULES.replace('{today}', today),
  ].join('\n')
}

function todayInTbilisi(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tbilisi' }).format(new Date())
}

/* ---------------------------------- tools --------------------------------- */

const DRAFT_SCHEMA = {
  type: 'object',
  description: 'Partial or complete profile draft. Omitted fields keep their current value.',
  properties: {
    name: { type: 'string', description: 'სახელი და გვარი' },
    email: { type: 'string' },
    photo_url: { type: 'string' },
    role: { type: 'string', enum: [...ROLES] },
    skills: { type: 'array', items: { type: 'string' }, description: `${MIN_SKILLS}–${MAX_SKILLS} short labels` },
    looking_for: { type: 'array', items: { type: 'string', enum: [...ROLES] } },
    goal: { type: 'string', enum: [...GOALS] },
    hours: { type: 'string', enum: [...HOURS] },
    city: { type: 'string', description: 'ქალაქი, ან "დისტანციურად"' },
    languages: { type: 'array', items: { type: 'string' } },
    bio: { type: 'string', description: 'მაქს. 300 სიმბოლო, პირველ პირში' },
    interests: { type: 'array', items: { type: 'string' } },
    linkedin: { type: 'string' },
    portfolio: { type: 'string' },
  },
  additionalProperties: false,
} as const

const TOOLS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'get_profile_schema',
      description: 'Returns the allowed values, limits and field list for the profile.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'validate_profile_draft',
      description: 'Merges a partial draft into the current profile and validates it. Nothing is saved.',
      parameters: {
        type: 'object',
        properties: { draft: DRAFT_SCHEMA },
        required: ['draft'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_profile',
      description:
        'SENSITIVE. Proposes saving the profile. Never writes: returns pending_confirmation and the user must confirm in the UI. Only call when validation passes.',
      parameters: {
        type: 'object',
        properties: { draft: DRAFT_SCHEMA },
        required: ['draft'],
        additionalProperties: false,
      },
    },
  },
]

function schemaForModel() {
  return {
    fields: {
      name: 'სავალდებულო, 2+ სიმბოლო',
      role: ROLES,
      skills: `${MIN_SKILLS}–${MAX_SKILLS} labels`,
      looking_for: ROLES,
      goal: GOALS,
      hours: HOURS,
      city: `ქალაქი ან "დისტანციურად"`,
      languages: LANGUAGE_OPTIONS,
      bio: 'მაქს. 300 სიმბოლო',
      interests: 'მაქს. 10',
      linkedin: 'სრული URL',
      portfolio: 'სრული URL',
    },
  }
}

interface ToolOutcome {
  result: unknown
  draft?: ProfileDraft
  pending?: PendingAction
}

function mergeDraft(current: ProfileDraft, incoming: unknown): ProfileDraft {
  const patch = (incoming && typeof incoming === 'object' ? incoming : {}) as Record<string, unknown>
  return normalizeDraft({ ...current, ...patch })
}

function executeTool(call: ToolCall, user: AssistantUser, current: ProfileDraft): ToolOutcome {
  const name = call.function.name
  let args: Record<string, unknown> = {}
  try {
    args = JSON.parse(call.function.arguments || '{}') as Record<string, unknown>
  } catch {
    return { result: { error: 'invalid_json_arguments' } }
  }

  if (name === 'get_profile_schema') return { result: schemaForModel() }

  if (name === 'validate_profile_draft') {
    const draft = mergeDraft(current, args.draft)
    const validation = validateDraft(draft)
    return {
      draft,
      result: {
        ok: validation.ok,
        missing: validation.missing,
        invalid_fields: Object.keys(validation.errors),
        draft,
      },
    }
  }

  if (name === 'save_profile') {
    const draft = mergeDraft(current, args.draft)
    const validation = validateDraft(draft)
    if (!validation.ok) {
      return {
        draft,
        result: {
          saved: false,
          ok: false,
          missing: validation.missing,
          message: 'სავალდებულო ველები არ არის შევსებული — არაფერი შენახულა. ჰკითხე მომხმარებელს.',
        },
      }
    }
    const pending = registerPending(user.id, draft)
    return {
      draft,
      pending,
      result: {
        saved: false,
        pending_confirmation: { action: 'save_profile', draft },
        message:
          'შენახვა არ შესრულდა: მომხმარებელს უნდა დააჭიროს დადასტურებას. უთხარი, რომ შეამოწმოს და დაადასტუროს.',
      },
    }
  }

  return { result: { error: `unknown_tool:${name}` } }
}

/* -------------------------------- persistence ------------------------------ */

async function ensureThread(client: SupabaseClient, userId: string, threadId: unknown): Promise<string> {
  if (typeof threadId === 'string' && threadId) {
    const { data } = await client.from('ai_threads').select('id').eq('id', threadId).maybeSingle()
    if (data?.id) return data.id as string
  }
  const id = randomUUID()
  const { error } = await client.from('ai_threads').insert({
    id,
    user_id: userId,
    agent: 'profile-assistant',
    title: 'ონბორდინგი',
  })
  if (error) throw new Error(`thread_create_failed: ${error.message}`)
  return id
}

async function loadHistory(client: SupabaseClient, threadId: string): Promise<ChatMessage[]> {
  const { data } = await client
    .from('ai_messages')
    .select('role, content, created_at')
    .eq('thread_id', threadId)
    .order('created_at', { ascending: true })
    .limit(HISTORY_LIMIT)
  if (!data) return []
  return (data as Array<{ role: string; content: string | null }>)
    .filter((row) => (row.role === 'user' || row.role === 'assistant') && row.content)
    .map((row) => ({ role: row.role as 'user' | 'assistant', content: row.content }))
}

async function persistMessages(
  client: SupabaseClient,
  threadId: string,
  userText: string,
  assistantText: string,
): Promise<void> {
  try {
    await client.from('ai_messages').insert([
      { id: randomUUID(), thread_id: threadId, role: 'user', content: userText.slice(0, 8000) },
      { id: randomUUID(), thread_id: threadId, role: 'assistant', content: assistantText.slice(0, 8000) },
    ])
  } catch {
    // History is best-effort; the chat itself already succeeded.
  }
}

/* --------------------------------- handlers -------------------------------- */

export interface AssistantRequestBody {
  message?: unknown
  cv_text?: unknown
  draft?: unknown
  thread_id?: unknown
}

export interface AssistantResponse {
  thread_id: string
  reply: string
  draft: ProfileDraft
  validation: { ok: boolean; errors: Record<string, string>; missing: string[] }
  pending: { token: string; action: 'save_profile'; draft: ProfileDraft } | null
  model: string | null
}

function asText(value: unknown, limit: number): string {
  return typeof value === 'string' ? value.trim().slice(0, limit) : ''
}

export async function handleProfileAssistant(args: {
  client: SupabaseClient
  user: AssistantUser
  body: AssistantRequestBody
}): Promise<AssistantResponse> {
  const message = asText(args.body.message, 4000)
  // Georgian text costs ~1 token per character; keep the CV well under Groq's free per-minute budget.
  const cvText = asText(
    typeof args.body.cv_text === 'string' ? args.body.cv_text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n') : '',
    Math.min(MAX_CV_CHARS, 5000),
  )
  if (!message && !cvText) throw new AgentInputError('empty_message')

  let draft = normalizeDraft({ ...normalizeDraft(args.body.draft), email: args.user.email ?? '' })
  const threadId = await ensureThread(args.client, args.user.id, args.body.thread_id)
  const history = await loadHistory(args.client, threadId)

  const parts: string[] = []
  parts.push(message || 'შეავსე პროფილი ქვემოთ მოცემული რეზიუმეს ტექსტიდან.')
  if (cvText) parts.push(`\n--- რეზიუმე / ტექსტი ---\n${cvText}`)
  parts.push(`\nმიმდინარე პროფილი (JSON): ${JSON.stringify(draft)}`)

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt(todayInTbilisi()) },
    ...history,
    { role: 'user', content: parts.join('\n') },
  ]

  let reply = ''
  let pending: PendingAction | null = null
  let model: string | null = null
  let finished = false

  const userIndex = messages.length - 1
  for (let step = 0; step < MAX_TOOL_STEPS && !finished; step += 1) {
    // After the first round the CV has been read into the draft; resending it in full
    // every step multiplies token use past the free per-minute limit.
    if (step === 1 && cvText.length > 1500) {
      const shortParts = parts.map((part) =>
        part.startsWith('\n--- რეზიუმე') ? `\n--- რეზიუმე (შემოკლებული) ---\n${cvText.slice(0, 1500)}…` : part,
      )
      messages[userIndex] = { role: 'user', content: shortParts.join('\n') }
    }
    const result = await groqChat(messages, TOOLS, { temperature: 0.2 })
    model = result.model
    const assistantMessage = result.message
    const toolCalls = assistantMessage.tool_calls ?? []

    messages.push({
      role: 'assistant',
      content: assistantMessage.content ?? null,
      ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    })

    if (toolCalls.length === 0) {
      reply = (assistantMessage.content ?? '').trim()
      finished = true
      break
    }

    if (assistantMessage.content?.trim()) reply = assistantMessage.content.trim()

    for (const call of toolCalls) {
      const outcome = executeTool(call, args.user, draft)
      if (outcome.draft) draft = outcome.draft
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        name: call.function.name,
        content: JSON.stringify(outcome.result).slice(0, 6000),
      })
      if (outcome.pending) {
        pending = outcome.pending
        finished = true
        break
      }
    }
  }

  if (pending && !reply) {
    reply = 'ველები შევამოწმე და ყველაფერი რიგზეა. დაადასტურე, რომ შევინახო.'
  }
  if (!reply) {
    reply = 'ვერ დავასრულე. სცადე თავიდან ან ჩასვი ტექსტი უფრო მოკლედ.'
  }

  await persistMessages(args.client, threadId, message || 'რეზიუმეს ტექსტი', reply)

  const validation = validateDraft(draft)
  return {
    thread_id: threadId,
    reply,
    draft,
    validation: { ok: validation.ok, errors: validation.errors as Record<string, string>, missing: validation.missing },
    pending: pending ? { token: pending.token, action: 'save_profile', draft: pending.draft } : null,
    model,
  }
}

/** Applies a confirmed pending save. Returns the saved profile row, or null when the token is stale. */
export async function confirmProfileSave(args: {
  client: SupabaseClient
  user: AssistantUser
  token: string
}): Promise<Record<string, unknown> | null> {
  const action = pendingActions.get(args.token)
  if (!action || action.userId !== args.user.id || Date.now() - action.createdAt > PENDING_TTL_MS) {
    pendingActions.delete(args.token)
    return null
  }
  pendingActions.delete(args.token)

  const validation = validateDraft(action.draft)
  if (!validation.ok) throw new Error('invalid_draft')

  return saveProfileDraft(args.client, args.user, action.draft)
}

export async function saveProfileDraft(
  client: SupabaseClient,
  user: AssistantUser,
  draft: ProfileDraft,
): Promise<Record<string, unknown>> {
  const row = draftToProfileRow(draft, user.id, user.email ?? draft.email)
  const { data, error } = await client
    .from('profiles')
    .upsert({ ...row, is_complete: true }, { onConflict: 'id' })
    .select()
    .single()
  if (error) throw new Error(`profile_save_failed: ${error.message}`)
  return data as Record<string, unknown>
}
