/**
 * Agent 2 — Task Designer (SPEC §9).
 * Reads the room, the team profiles, the task templates and the Georgian
 * calendar (Nager.Date), then publishes a sprint plan through the sensitive
 * `publish_sprint` tool. Publishing stores the draft with the author's
 * confirmation; the other member still has to confirm in the UI.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { groqChat, type ChatMessage, type ToolCall, type ToolDefinition } from './groq'
import { holidaysBetween, workingDays, type Holiday } from './holidays'

export interface PlanTask {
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
  tasks: PlanTask[]
}

export interface TeamMember {
  id: string
  name: string
  role: string
  skills: string[] | null
  hours: string | null
}

export interface RoomContext {
  id: string
  name: string
  goal: string | null
  status: string
  start_date: string
  end_date: string
  stress_date: string | null
  stress_moment: string | null
  members: TeamMember[]
}

export class PlanError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message)
    this.name = 'PlanError'
  }
}

const MAX_TOOL_STEPS = 8

export async function loadRoom(client: SupabaseClient, sprintId: string): Promise<RoomContext> {
  const { data, error } = await client.rpc('room_detail', { p_sprint: sprintId })
  if (error) {
    if (error.message.includes('not_a_member')) throw new PlanError('not_a_member', 403)
    if (error.message.includes('not_authenticated')) throw new PlanError('unauthorized', 401)
    throw new PlanError('room_unavailable', 404)
  }
  const room = (data ?? {}) as Record<string, unknown>
  if (!room.id) throw new PlanError('room_unavailable', 404)

  return {
    id: String(room.id),
    name: String(room.name ?? 'საცდელი პროექტი'),
    goal: typeof room.goal === 'string' ? room.goal : null,
    status: String(room.status ?? 'planning'),
    start_date: String(room.start_date ?? ''),
    end_date: String(room.end_date ?? ''),
    stress_date: typeof room.stress_date === 'string' ? room.stress_date : null,
    stress_moment: typeof room.stress_moment === 'string' ? room.stress_moment : null,
    members: Array.isArray(room.members) ? (room.members as TeamMember[]) : [],
  }
}

/* ------------------------------- validation ------------------------------- */

export function validatePlan(
  plan: SprintPlan,
  room: RoomContext,
  working: string[],
  holidays: Holiday[],
): string[] {
  const issues: string[] = []
  const memberIds = new Set(room.members.map((member) => member.id))
  const workSet = new Set(working)
  const tasks = Array.isArray(plan.tasks) ? plan.tasks : []

  if (tasks.length < 4) issues.push('გეგმაში მინიმუმ 4 დავალება უნდა იყოს')
  if (tasks.length > 20) issues.push('გეგმაში ძალიან ბევრი დავალებაა (მაქსიმუმ 20)')

  tasks.forEach((task, index) => {
    const label = `#${index + 1}`
    if (!task.title || !String(task.title).trim()) issues.push(`${label}: სათაური ცარიელია`)
    if (!task.owner || !memberIds.has(task.owner)) {
      issues.push(`${label}: შემსრულებელი გუნდის წევრი არ არის`)
    }
    if (!task.due_date || task.due_date < room.start_date || task.due_date > room.end_date) {
      issues.push(`${label}: ვადა სპრინტის თარიღებს გარეთაა`)
    } else if (!workSet.has(task.due_date)) {
      const holiday = holidays.find((item) => item.date === task.due_date)
      issues.push(`${label}: ${task.due_date} არასამუშაო დღეა${holiday ? ` (${holiday.name})` : ''}`)
    }
    const hours = Number(task.hours)
    if (!Number.isFinite(hours) || hours <= 0 || hours > 8) {
      issues.push(`${label}: საათები 0.5–8 შორის უნდა იყოს`)
    }
  })

  return issues
}

function normalizePlan(raw: unknown, room: RoomContext): SprintPlan {
  const source = (raw ?? {}) as Record<string, unknown>
  const tasks = Array.isArray(source.tasks) ? source.tasks : []
  return {
    name: typeof source.name === 'string' && source.name.trim() ? source.name.trim().slice(0, 120) : room.name,
    goal:
      typeof source.goal === 'string' && source.goal.trim()
        ? source.goal.trim().slice(0, 400)
        : (room.goal ?? ''),
    tasks: tasks.map((item, index) => {
      const row = (item ?? {}) as Record<string, unknown>
      return {
        title: String(row.title ?? '').trim().slice(0, 160),
        instruction: String(row.instruction ?? '').trim().slice(0, 1200),
        owner: String(row.owner ?? '').trim(),
        due_date: String(row.due_date ?? '').slice(0, 10),
        hours: Number(row.hours ?? 0),
        position: index,
      }
    }),
  }
}

/* --------------------------------- prompt --------------------------------- */

function systemPrompt(room: RoomContext, working: string[], holidays: Holiday[], note: string): string {
  const members = room.members
    .map(
      (member) =>
        `- id=${member.id} | ${member.name} | ${member.role ?? '—'} | უნარები: ${
          Array.isArray(member.skills) ? member.skills.join(', ') : '—'
        } | კვირაში: ${member.hours ?? '—'}`,
    )
    .join('\n')

  return [
    'You are "დავალებების დიზაინერი" (Task Designer) for CoFound Lab: a 7–14 day trial project between two co-founders.',
    'Your job: turn the room goal into a concrete, realistic sprint plan with clear deliverables.',
    '',
    'RULES:',
    '- Georgian only. Titles and instructions must be short, concrete and verifiable.',
    '- Every task has exactly one owner from the team list (use the id, never the name).',
    '- Every due_date must be one of the WORKING DAYS listed below. Never schedule on a holiday or weekend.',
    '- hours: 0.5–8 per task. Balance the load between members according to their weekly hours.',
    '- 6–14 tasks for 7–14 days. No filler like "დაგეგმე შეხვედრა" unless it has a deliverable.',
    '- The first tasks should be research/validation, then build, then a presentable result at the end.',
    '- Always call get_sprint_calendar and get_team_profiles before writing the plan, then check_plan, then publish_sprint.',
    '- publish_sprint is SENSITIVE: it stores the draft and the other member must still confirm it.',
    '',
    `ROOM: ${room.name}`,
    `GOAL: ${room.goal ?? '—'}`,
    `DATES: ${room.start_date} .. ${room.end_date}`,
    `STRESS CHECK: ${room.stress_date ?? '—'} (${room.stress_moment ?? 'midpoint'}) — keep that day light.`,
    '',
    'TEAM:',
    members || '- (no members)',
    '',
    `WORKING DAYS: ${working.join(', ')}`,
    `HOLIDAYS: ${holidays.length > 0 ? holidays.map((h) => `${h.date} ${h.name}`).join('; ') : '—'}`,
    note ? `\nCHANGE REQUEST FROM THE TEAM: ${note}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

/* ---------------------------------- tools --------------------------------- */

const PLAN_SCHEMA = {
  type: 'object',
  description: 'Sprint plan. Every task needs an owner id from the team list and a working-day due date.',
  properties: {
    name: { type: 'string' },
    goal: { type: 'string' },
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          instruction: { type: 'string' },
          owner: { type: 'string', description: 'team member id' },
          due_date: { type: 'string', description: 'YYYY-MM-DD, a working day inside the sprint' },
          hours: { type: 'number' },
        },
        required: ['title', 'instruction', 'owner', 'due_date', 'hours'],
        additionalProperties: false,
      },
    },
  },
  required: ['name', 'goal', 'tasks'],
  additionalProperties: false,
} as const

const TOOLS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'get_team_profiles',
      description: 'Team members of this room with their ids, roles, skills and weekly hours.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_task_templates',
      description: 'Trial-project templates from the library (area, title, summary, stages). Pick one that fits the team and the room goal.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_sprint_calendar',
      description: 'Sprint dates, working days (no weekends/holidays) and the Georgian public holidays.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'check_plan',
      description: 'Validates a plan draft against the calendar and the team. Returns the list of problems.',
      parameters: {
        type: 'object',
        properties: { plan: PLAN_SCHEMA },
        required: ['plan'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'publish_sprint',
      description:
        'SENSITIVE. Stores the plan draft for the room. The other member must confirm before it becomes active.',
      parameters: {
        type: 'object',
        properties: { plan: PLAN_SCHEMA },
        required: ['plan'],
        additionalProperties: false,
      },
    },
  },
]

interface PlanToolContext {
  room: RoomContext
  working: string[]
  holidays: Holiday[]
  templates: Array<Record<string, unknown>>
}

function executeTool(
  call: ToolCall,
  context: PlanToolContext,
): { result: unknown; plan?: SprintPlan; published?: boolean } {
  const name = call.function.name
  let args: Record<string, unknown> = {}
  try {
    args = JSON.parse(call.function.arguments || '{}') as Record<string, unknown>
  } catch {
    return { result: { error: 'invalid_json_arguments' } }
  }

  if (name === 'get_team_profiles') {
    return { result: { members: context.room.members } }
  }

  if (name === 'list_task_templates') {
    return { result: { templates: context.templates } }
  }

  if (name === 'get_sprint_calendar') {
    return {
      result: {
        start_date: context.room.start_date,
        end_date: context.room.end_date,
        stress_date: context.room.stress_date,
        working_days: context.working,
        holidays: context.holidays,
      },
    }
  }

  if (name === 'check_plan' || name === 'publish_sprint') {
    const plan = normalizePlan(args.plan, context.room)
    const issues = validatePlan(plan, context.room, context.working, context.holidays)
    if (name === 'check_plan') return { plan, result: { ok: issues.length === 0, issues } }
    if (issues.length > 0) {
      return { plan, result: { published: false, issues, message: 'გეგმა ჯერ არ არის მზად — გაასწორე ხარვეზები.' } }
    }
    return {
      plan,
      published: true,
      result: {
        published: false,
        pending_confirmation: true,
        message:
          'გეგმა შენახულია პროექტის ოთახში და ელოდება ორივე წევრის დადასტურებას. უთხარი მომხმარებელს, რომ გადახედოს და დაადასტუროს.',
      },
    }
  }

  return { result: { error: `unknown_tool:${name}` } }
}

/* -------------------------------- generator ------------------------------- */

interface GeneratedPlan {
  plan: SprintPlan | null
  reply: string
  model: string | null
  issues: string[]
}

async function generatePlan(args: {
  client: SupabaseClient
  admin: SupabaseClient | null
  room: RoomContext
  note: string
}): Promise<GeneratedPlan> {
  const { room } = args
  const holidays = await holidaysBetween(room.start_date, room.end_date, args.admin)
  const working = workingDays(room.start_date, room.end_date, holidays)

  let templates: Array<Record<string, unknown>> = []
  try {
    const { data } = await args.client
      .from('task_templates')
      .select('id, area, title, summary, stages')
      .limit(20)
    templates = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : []
  } catch {
    templates = []
  }

  const context: PlanToolContext = { room, working, holidays, templates }
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt(room, working, holidays, args.note) },
    {
      role: 'user',
      content: args.note
        ? `შეცვალე გეგმა ამ მოთხოვნის მიხედვით: ${args.note}`
        : 'შეადგინე სპრინტის გეგმა ამ პროექტისთვის.',
    },
  ]

  let reply = ''
  let plan: SprintPlan | null = null
  let model: string | null = null
  let issues: string[] = []

  for (let step = 0; step < MAX_TOOL_STEPS; step += 1) {
    const result = await groqChat(messages, TOOLS, { temperature: 0.3, maxTokens: 2200 })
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
      const outcome = executeTool(call, context)
      if (outcome.plan) {
        plan = outcome.plan
        issues = validatePlan(outcome.plan, room, working, holidays)
      }
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        name: call.function.name,
        content: JSON.stringify(outcome.result).slice(0, 6000),
      })
      if (outcome.published && outcome.plan) {
        return { plan: outcome.plan, reply: reply || 'გეგმა მზადაა.', model, issues: [] }
      }
    }
  }

  return { plan, reply, model, issues }
}


/* --------------------------- repair + fallback ---------------------------- */

/** Fix the mistakes the model makes most often: names instead of ids, dates on
 *  weekends/holidays or outside the sprint, hours out of range. */
export function repairPlan(plan: SprintPlan, room: RoomContext, working: string[]): SprintPlan {
  const ids = new Set(room.members.map((member) => member.id))
  const byName = new Map(room.members.map((member) => [member.name.trim().toLowerCase(), member.id]))
  const days = working.length > 0 ? working : [room.end_date]
  const snap = (date: string): string => {
    if (days.includes(date)) return date
    const earlier = days.filter((day) => day <= date)
    return earlier.length > 0 ? earlier[earlier.length - 1] : days[0]
  }
  const tasks = (Array.isArray(plan.tasks) ? plan.tasks : []).slice(0, 20).map((task, index) => {
    const raw = String(task.owner ?? '').trim()
    let owner = ids.has(raw) ? raw : (byName.get(raw.toLowerCase()) ?? '')
    if (!owner) {
      const partial = room.members.find((member) => raw && member.name.toLowerCase().includes(raw.toLowerCase()))
      owner = partial?.id ?? room.members[index % Math.max(1, room.members.length)]?.id ?? raw
    }
    const hours = Number(task.hours)
    return {
      ...task,
      title: String(task.title ?? '').trim() || `დავალება ${index + 1}`,
      owner,
      due_date: snap(String(task.due_date ?? '').slice(0, 10) || days[days.length - 1]),
      hours: Number.isFinite(hours) ? Math.min(8, Math.max(0.5, hours)) : 2,
      position: index,
    }
  })
  return { ...plan, tasks }
}

const FALLBACK_STAGES: Array<[string, string, number]> = [
  ['პრობლემის და აუდიტორიის აღწერა', 'ერთ გვერდზე ჩამოწერე, ვისთვის არის პროექტი და რა პრობლემას წყვეტს.', 2],
  ['5 მოკლე ინტერვიუ ან გამოკითხვა', 'ჰკითხე 5 ადამიანს და შეაჯამე ძირითადი პასუხები.', 3],
  ['გადაწყვეტის მონახაზი', 'ჩამოწერე 3 ძირითადი ფუნქცია ან ნაბიჯი და შეარჩიეთ ერთი.', 2],
  ['პროტოტიპის პირველი ვერსია', 'მოამზადე ლენდინგი, მაკეტი ან სამუშაო ფაილი, რომლის ჩვენებაც შეიძლება.', 4],
  ['ტესტი 3 ადამიანზე', 'აჩვენე პროტოტიპი 3 ადამიანს და ჩაიწერე უკუკავშირი.', 2],
  ['გაუმჯობესება უკუკავშირის მიხედვით', 'გაასწორე 2–3 ყველაზე მნიშვნელოვანი შენიშვნა.', 3],
  ['შედეგის პრეზენტაცია', 'მოამზადე 5 სლაიდი: პრობლემა, გადაწყვეტა, ტესტის შედეგი, შემდეგი ნაბიჯი.', 2],
  ['შეჯამება და დასკვნა', 'ერთად დაწერეთ, რა გამოვიდა და რას გააკეთებდით სხვაგვარად.', 1],
]

/** Deterministic plan used when the model cannot produce a valid one. */
export function fallbackPlan(room: RoomContext, working: string[]): SprintPlan {
  const days = working.length > 0 ? working : [room.end_date]
  const members = room.members.length > 0 ? room.members : [{ id: '', name: '', role: '', skills: null, hours: null }]
  const count = Math.min(FALLBACK_STAGES.length, Math.max(6, Math.min(8, days.length + 1)))
  const tasks = FALLBACK_STAGES.slice(0, count).map(([title, instruction, hours], index) => ({
    title,
    instruction,
    owner: members[index % members.length].id,
    // Spread deadlines evenly over the working days; the last task lands on the last one.
    due_date: days[Math.max(0, Math.ceil(((index + 1) * days.length) / count) - 1)],
    hours,
    position: index,
  }))
  return { name: room.name, goal: room.goal ?? 'საცდელი პროექტის შედეგის მომზადება', tasks }
}

/* -------------------------------- handlers -------------------------------- */

export interface DesignResult {
  plan: SprintPlan | null
  reply: string
  model: string | null
  stored: boolean
  issues: string[]
}

export async function designPlan(args: {
  client: SupabaseClient
  admin: SupabaseClient | null
  userId: string
  sprintId: string
  note?: string
}): Promise<DesignResult> {
  const room = await loadRoom(args.client, args.sprintId)
  if (room.status !== 'planning') throw new PlanError('room_not_planning', 409)

  const generated = await generatePlan({
    client: args.client,
    admin: args.admin,
    room,
    note: (args.note ?? '').slice(0, 1000),
  }).catch((error: unknown) => {
    // Any AI failure — including Groq's free-tier limit (429) — falls back to the template
    // plan, so the team always gets a plan instead of an error.
    const limited = (error as { status?: number })?.status === 429
    console.warn('[rooms:design] model call failed, using fallback:', String((error as Error)?.message ?? error))
    return { plan: null, reply: '', model: null, issues: [limited ? 'model_rate_limited' : 'model_failed'] } as GeneratedPlan
  })

  const holidays = await holidaysBetween(room.start_date, room.end_date, args.admin)
  const working = workingDays(room.start_date, room.end_date, holidays)

  // Repair the model's plan first; if it is still invalid (or missing), use the
  // deterministic fallback so the team always gets a plan to review.
  let plan = generated.plan ? repairPlan(generated.plan, room, working) : null
  let issues = plan ? validatePlan(plan, room, working, holidays) : ['no_plan']
  let reply = generated.reply
  if (!plan || issues.length > 0) {
    console.warn('[rooms:design] model plan rejected, using fallback:', issues.slice(0, 5).join(' | '))
    plan = fallbackPlan(room, working)
    issues = validatePlan(plan, room, working, holidays)
    reply = generated.issues.includes('model_rate_limited')
      ? 'AI-ის უფასო ლიმიტი ამ წუთში ამოწურულია, ამიტომ გეგმა მზა შაბლონით შევადგინე. გადახედე და საჭიროების შემთხვევაში შეცვალე.'
      : 'AI-მ ზუსტი გეგმა ვერ შეადგინა, ამიტომ მზა შაბლონით შევადგინე. გადახედე და საჭიროების შემთხვევაში შეცვალე.'
  }
  if (issues.length > 0) {
    console.warn('[rooms:design] fallback plan invalid:', issues.slice(0, 5).join(' | '))
    return { plan, reply, model: generated.model, stored: false, issues }
  }

  if (!args.admin) throw new PlanError('service_unavailable', 503)

  const { error } = await args.admin.rpc('room_plan_store', {
    p_sprint: args.sprintId,
    p_plan: plan,
    p_user: args.userId,
  })
  if (error) throw new PlanError(`plan_store_failed: ${error.message}`, 502)

  return {
    plan,
    reply: reply || 'გეგმა მზადაა — გადახედე და დაადასტურე.',
    model: generated.model,
    stored: true,
    issues: [],
  }
}

/** Up to three idea changes per sprint (enforced by room_plan_replace). */
export async function changePlan(args: {
  client: SupabaseClient
  admin: SupabaseClient | null
  userId: string
  sprintId: string
  instruction: string
}): Promise<DesignResult> {
  if (!args.admin) throw new PlanError('service_unavailable', 503)
  const room = await loadRoom(args.client, args.sprintId)

  const generated = await generatePlan({
    client: args.client,
    admin: args.admin,
    room,
    note: args.instruction.slice(0, 1000),
  })

  if (!generated.plan) {
    return { plan: null, reply: generated.reply, model: generated.model, stored: false, issues: generated.issues }
  }
  if (generated.issues.length > 0) {
    return {
      plan: generated.plan,
      reply: generated.reply,
      model: generated.model,
      stored: false,
      issues: generated.issues,
    }
  }

  const { error } = await args.admin.rpc('room_plan_replace', {
    p_sprint: args.sprintId,
    p_plan: generated.plan,
    p_actor: args.userId,
  })
  if (error) {
    if (error.message.includes('idea')) throw new PlanError('idea_limit_reached', 409)
    if (error.message.includes('not_planning')) throw new PlanError('room_not_planning', 409)
    throw new PlanError(`plan_replace_failed: ${error.message}`, 502)
  }

  return {
    plan: generated.plan,
    reply: generated.reply || 'გეგმა განახლდა.',
    model: generated.model,
    stored: true,
    issues: [],
  }
}
