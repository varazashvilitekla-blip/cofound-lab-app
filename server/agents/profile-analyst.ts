/**
 * Agent 4 — Profile Analyst (SPEC §8/§9).
 *
 * Deterministic part: `compute_profile_metrics` in SQL. The model never sees
 * anything except those numbers, and it only runs when `full_analysis` is true
 * (at least two completed sprints). The result is stored on `profiles.metrics`
 * and the 2–3 sentence summary on `profiles.ai_summary`.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { groqChat, isGroqConfigured } from './groq'

export class AnalystError extends Error {
  constructor(
    readonly code: string,
    readonly status = 400,
  ) {
    super(code)
    this.name = 'AnalystError'
  }
}

export interface AnalystResult {
  metrics: Record<string, unknown>
  summary: string | null
  generated: boolean
}

const SYSTEM_PROMPT = `შენ ხარ CoFound Lab-ის პროფილის ანალიტიკოსი.
მოგცემენ მხოლოდ რიცხვებს დასრულებული საცდელი პროექტებიდან.
დაწერე 2–3 წინადადება ქართულად იმაზე, თუ რას აჩვენებს ეს რიცხვები თანამშრომლობის სანდოობაზე.
მკაცრი წესები:
- გამოიყენე მხოლოდ მოცემული რიცხვები. არ გამოიგონო ფაქტები, პროექტები, ადამიანები ან უნარები.
- არ ახსენო, რომ ხარ AI. არ დაწერო რჩევები ან ხელოვნური ქება.
- თუ რომელიმე მაჩვენებელი null-ია, ნუ გამოიგონებ — უბრალოდ არ ახსენო.
- მიმართე „შენ“-ით, მოკლე საქმიანი წინადადებები, ძახილის ნიშნის და emoji-ს გარეშე.`

/** Numeric fields only — never names, never free text. */
function numbersOnly(metrics: Record<string, unknown>): Record<string, unknown> {
  return {
    completed_sprints: metrics.sprints ?? 0,
    completed_sprints_weighted: metrics.sprints_weighted ?? 0,
    tasks_taken: metrics.tasks_taken ?? 0,
    tasks_done: metrics.tasks_done ?? 0,
    completion_percent: metrics.completion ?? 0,
    on_time_percent: metrics.on_time ?? null,
    on_time_after_stress_percent: metrics.on_time_after_stress ?? null,
    continued_yes_count: metrics.continue_yes ?? 0,
    reviews_received: metrics.reviews_received ?? 0,
    full_analysis: Boolean(metrics.full_analysis),
  }
}

function signature(metrics: Record<string, unknown>): string {
  return [
    metrics.sprints,
    metrics.tasks_done,
    metrics.completion,
    metrics.on_time,
    metrics.on_time_after_stress,
    metrics.reviews_received,
    metrics.continue_yes,
  ].join('|')
}

export async function analyzeProfile(input: {
  client: SupabaseClient
  admin: SupabaseClient | null
  userId: string
}): Promise<AnalystResult> {
  const { data, error } = await input.client.rpc('compute_profile_metrics', {
    p_user: input.userId,
  })
  if (error) throw new AnalystError('metrics_failed', 502)

  const metrics = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  const full = Boolean(metrics.full_analysis)
  const writer = input.admin ?? input.client

  const { data: existing } = await writer
    .from('profiles')
    .select('metrics, ai_summary')
    .eq('id', input.userId)
    .maybeSingle()

  const previous = (existing?.metrics ?? {}) as Record<string, unknown>
  const previousSummary =
    typeof existing?.ai_summary === 'string' && existing.ai_summary.trim()
      ? existing.ai_summary.trim()
      : null

  await writer.from('profiles').update({ metrics }).eq('id', input.userId)

  // Not enough history: no summary at all (SPEC §9 — "მონაცემი ჯერ ცოტაა").
  if (!full) {
    if (previousSummary) {
      await writer.from('profiles').update({ ai_summary: null }).eq('id', input.userId)
    }
    return { metrics, summary: null, generated: false }
  }

  // Same numbers and an existing summary: keep it, no model call.
  if (previousSummary && signature(previous) === signature(metrics)) {
    return { metrics, summary: previousSummary, generated: false }
  }

  if (!isGroqConfigured()) {
    return { metrics, summary: previousSummary, generated: false }
  }

  try {
    const { message } = await groqChat(
      [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: JSON.stringify(numbersOnly(metrics)) },
      ],
      [],
      { temperature: 0.2, maxTokens: 220 },
    )
    const summary = (message.content ?? '').trim().slice(0, 600)
    if (!summary) return { metrics, summary: previousSummary, generated: false }

    await writer.from('profiles').update({ ai_summary: summary }).eq('id', input.userId)
    return { metrics, summary, generated: true }
  } catch {
    // Metrics are still saved; the summary can be retried on the next view.
    return { metrics, summary: previousSummary, generated: false }
  }
}
