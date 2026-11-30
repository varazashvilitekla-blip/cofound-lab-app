/**
 * Agent 3 — Project Assistant (SPEC §9).
 * Answers from the room's real data through tools, can move tasks, and accepts
 * voice input (Deepgram transcript) exposed both as a request mode and as the
 * `transcribe_voice` tool.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { groqChat, type ChatMessage, type ToolCall, type ToolDefinition } from './groq'
import { loadRoom, PlanError, type RoomContext } from './task-designer'

export interface VoiceInput {
  transcript: string
  confidence: number
  duration?: number
}

export interface AssistantResult {
  reply: string
  model: string | null
  voice: boolean
  transcript: string | null
}

const MAX_TOOL_STEPS = 6
const LOW_CONFIDENCE = 0.5

const RETRY_MESSAGE =
  'ხმა ვერ ამოვიცანი. სცადე თავიდან ან მომწერე ტექსტით.'

interface RoomTask {
  id: string
  title: string
  instruction: string | null
  owner: string | null
  status: string
  due_date: string | null
  hours: number | null
  done_at?: string | null
  comments?: Array<Record<string, unknown>>
}

interface RoomFile {
  id: string
  name: string
  is_result: boolean
  created_at: string
}

interface Detail {
  tasks: RoomTask[]
  files: RoomFile[]
  progress: Record<string, number>
  members: Array<{ id: string; name: string }>
  days_left: number
  stress_active: boolean
  status: string
}

async function loadDetail(client: SupabaseClient, sprintId: string): Promise<Detail> {
  const { data } = await client.rpc('room_detail', { p_sprint: sprintId })
  const room = (data ?? {}) as Record<string, unknown>
  return {
    tasks: Array.isArray(room.tasks) ? (room.tasks as RoomTask[]) : [],
    files: Array.isArray(room.files) ? (room.files as RoomFile[]) : [],
    progress: (room.progress ?? {}) as Record<string, number>,
    members: Array.isArray(room.members) ? (room.members as Array<{ id: string; name: string }>) : [],
    days_left: Number(room.days_left ?? 0),
    stress_active: Boolean(room.stress_active),
    status: String(room.status ?? 'active'),
  }
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

/** Small deterministic CSV summary — no model involved. */
export function summarizeCsv(text: string): Record<string, unknown> {
  const clean = text.replace(/\r/g, '').trim()
  if (!clean) return { error: 'empty_csv' }
  const lines = clean.split('\n').filter((line) => line.trim().length > 0)
  const delimiter = [',', ';', '\t'].sort(
    (a, b) => lines[0].split(b).length - lines[0].split(a).length,
  )[0]
  const header = lines[0].split(delimiter).map((cell) => cell.trim().replace(/^"|"$/g, ''))
  const body = lines.slice(1, 501).map((line) => line.split(delimiter))
  const numeric: Record<string, { sum: number; avg: number; count: number }> = {}

  header.forEach((name, index) => {
    let sum = 0
    let count = 0
    body.forEach((cells) => {
      const raw = (cells[index] ?? '').replace(/["\s₾$€]/g, '')
      const value = Number(raw)
      if (raw !== '' && Number.isFinite(value)) {
        sum += value
        count += 1
      }
    })
    if (count > 0) numeric[name] = { sum: Math.round(sum * 100) / 100, avg: Math.round((sum / count) * 100) / 100, count }
  })

  return {
    rows: Math.max(0, lines.length - 1),
    columns: header,
    numeric,
    sample: body.slice(0, 5),
    truncated: lines.length > 501,
  }
}

function systemPrompt(room: RoomContext): string {
  return [
    'You are "პროექტის ასისტენტი" for CoFound Lab trial project rooms.',
    'Answer in Georgian, short and concrete (max ~6 sentences unless asked for a list).',
    'Use the tools for every factual claim about tasks, owners, dates, progress or files. Never invent task titles or dates.',
    'You may move a task with update_task_status only when the user clearly asks for it; otherwise suggest it.',
    'When the message comes from voice, the caller already prefixed the transcript; treat it as a normal request.',
    'If something is not in the data, say so plainly and suggest the next step.',
    '',
    `ROOM: ${room.name}`,
    `GOAL: ${room.goal ?? '—'}`,
    `DATES: ${room.start_date} .. ${room.end_date} (today ${today()})`,
    `MEMBERS: ${room.members.map((member) => `${member.name} (${member.id})`).join(', ') || '—'}`,
  ].join('\n')
}

const TOOLS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'project_status',
      description: 'Room progress: counts by status, days left, stress moment, plan state.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_tasks',
      description: 'Tasks of the room, optionally filtered by status or owner.',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['todo', 'doing', 'done'] },
          owner: { type: 'string', description: 'member id' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'suggest_priorities',
      description: 'Deterministic priority order: overdue first, then nearest due date, then in-progress.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_task_status',
      description: 'Move one task to todo/doing/done. Only when the user asked for it.',
      parameters: {
        type: 'object',
        properties: {
          task_id: { type: 'string' },
          status: { type: 'string', enum: ['todo', 'doing', 'done'] },
        },
        required: ['task_id', 'status'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_team_chat',
      description: 'Last 20 room chat messages.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'analyze_csv',
      description: 'Summarize a small CSV the user pasted (columns, rows, numeric sums/averages).',
      parameters: {
        type: 'object',
        properties: { csv: { type: 'string', description: 'raw CSV text, max 1MB' } },
        required: ['csv'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'find_due_reminders',
      description: 'Tasks due within the next 2 days that are not done.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'transcribe_voice',
      description: 'Returns the Georgian transcript of the current voice message, if the request came from voice.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
]

interface ToolContext {
  client: SupabaseClient
  room: RoomContext
  detail: Detail
  voice: VoiceInput | null
}

async function executeTool(call: ToolCall, context: ToolContext): Promise<unknown> {
  const name = call.function.name
  let args: Record<string, unknown> = {}
  try {
    args = JSON.parse(call.function.arguments || '{}') as Record<string, unknown>
  } catch {
    return { error: 'invalid_json_arguments' }
  }

  if (name === 'project_status') {
    return {
      name: context.room.name,
      status: context.detail.status,
      days_left: context.detail.days_left,
      stress_active: context.detail.stress_active,
      stress_date: context.room.stress_date,
      progress: context.detail.progress,
      plan_confirmed: context.detail.status !== 'planning',
      files: context.detail.files.length,
    }
  }

  if (name === 'list_tasks') {
    const status = typeof args.status === 'string' ? args.status : null
    const owner = typeof args.owner === 'string' ? args.owner : null
    return {
      tasks: context.detail.tasks
        .filter((task) => (status ? task.status === status : true))
        .filter((task) => (owner ? task.owner === owner : true))
        .map((task) => ({
          id: task.id,
          title: task.title,
          owner: task.owner,
          status: task.status,
          due_date: task.due_date,
          hours: task.hours,
        })),
    }
  }

  if (name === 'suggest_priorities') {
    const now = today()
    const open = context.detail.tasks.filter((task) => task.status !== 'done')
    const ordered = [...open].sort((a, b) => {
      const aOverdue = a.due_date && a.due_date < now ? 0 : 1
      const bOverdue = b.due_date && b.due_date < now ? 0 : 1
      if (aOverdue !== bOverdue) return aOverdue - bOverdue
      if (a.status !== b.status) return a.status === 'doing' ? -1 : 1
      return String(a.due_date ?? '9999').localeCompare(String(b.due_date ?? '9999'))
    })
    return {
      priorities: ordered.slice(0, 6).map((task, index) => ({
        rank: index + 1,
        id: task.id,
        title: task.title,
        due_date: task.due_date,
        status: task.status,
        overdue: Boolean(task.due_date && task.due_date < now),
      })),
    }
  }

  if (name === 'update_task_status') {
    const taskId = String(args.task_id ?? '')
    const status = String(args.status ?? '')
    if (!taskId || !['todo', 'doing', 'done'].includes(status)) {
      return { error: 'invalid_task_or_status' }
    }
    const { data, error } = await context.client.rpc('room_task_update', {
      p_task: taskId,
      p_status: status,
    })
    if (error) return { error: error.message }
    return { updated: true, result: data }
  }

  if (name === 'get_team_chat') {
    const { data } = await context.client
      .from('room_messages')
      .select('sender, body, created_at')
      .eq('sprint_id', context.room.id)
      .order('created_at', { ascending: false })
      .limit(20)
    return { messages: Array.isArray(data) ? data.reverse() : [] }
  }

  if (name === 'analyze_csv') {
    const csv = typeof args.csv === 'string' ? args.csv : ''
    if (csv.length > 1024 * 1024) return { error: 'csv_too_large' }
    return summarizeCsv(csv)
  }

  if (name === 'find_due_reminders') {
    const soon = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10)
    return {
      reminders: context.detail.tasks
        .filter((task) => task.status !== 'done' && task.due_date && task.due_date <= soon)
        .map((task) => ({ id: task.id, title: task.title, due_date: task.due_date })),
    }
  }

  if (name === 'transcribe_voice') {
    if (!context.voice) return { error: 'no_voice_message' }
    return {
      transcript: context.voice.transcript,
      confidence: context.voice.confidence,
      duration: context.voice.duration ?? null,
    }
  }

  return { error: `unknown_tool:${name}` }
}

export async function askProjectAssistant(args: {
  client: SupabaseClient
  userId: string
  sprintId: string
  message?: string
  voice?: VoiceInput | null
}): Promise<AssistantResult> {
  const room = await loadRoom(args.client, args.sprintId)
  const detail = await loadDetail(args.client, args.sprintId)

  const voice = args.voice ?? null
  if (voice) {
    const transcript = (voice.transcript ?? '').trim()
    if (!transcript || Number(voice.confidence ?? 0) < LOW_CONFIDENCE) {
      return { reply: RETRY_MESSAGE, model: null, voice: true, transcript: transcript || null }
    }
  }

  const text = voice ? voice.transcript.trim() : (args.message ?? '').trim()
  if (!text) throw new PlanError('empty_message', 400)
  if (text.length > 4000) throw new PlanError('message_too_long', 400)

  const context: ToolContext = { client: args.client, room, detail, voice }
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt(room) },
    { role: 'user', content: text },
  ]

  let reply = ''
  let model: string | null = null

  for (let step = 0; step < MAX_TOOL_STEPS; step += 1) {
    const result = await groqChat(messages, TOOLS, { temperature: 0.2, maxTokens: 900 })
    model = result.model
    const assistant = result.message
    const calls = assistant.tool_calls ?? []

    messages.push({
      role: 'assistant',
      content: assistant.content ?? null,
      ...(calls.length > 0 ? { tool_calls: calls } : {}),
    })
    if (assistant.content?.trim()) reply = assistant.content.trim()
    if (calls.length === 0) break

    for (const call of calls) {
      const output = await executeTool(call, context)
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        name: call.function.name,
        content: JSON.stringify(output).slice(0, 6000),
      })
    }
  }

  if (!reply) reply = 'ვერ მოვიძიე პასუხი. სცადე სხვანაირად ჩამოაყალიბო კითხვა.'

  if (voice) {
    reply = `გავიგე: ${voice.transcript.trim()}\n\n${reply}`
  }

  return { reply, model, voice: Boolean(voice), transcript: voice ? voice.transcript.trim() : null }
}
