/**
 * Hourly, idempotent scheduler (SPEC §9/§11).
 * `claim_notification('hourly:<YYYY-MM-DDTHH>')` is the idempotency gate, so a
 * restart or a second replica cannot send the same email twice in one hour.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { isMailConfigured, sendMail } from './mailer'

export interface SchedulerResult {
  key: string
  ran: boolean
  emails: number
  failed: number
  skipped?: string
}

interface EmailPrefs {
  reminders?: boolean
  stress?: boolean
  inactivity?: boolean
  invites?: boolean
}

interface BaseRow {
  user_id: string
  user_name: string | null
  user_email: string | null
  email_prefs: EmailPrefs | null
}

interface ReminderRow extends BaseRow {
  task_id: string
  title: string
  due_date: string
  sprint_id: string
  sprint_name: string
  days_left: number
}

interface StressRow extends BaseRow {
  sprint_id: string
  sprint_name: string
  stress_date: string
  stress_moment: string | null
}

interface InactiveRow extends BaseRow {
  sprint_id: string
  sprint_name: string
  last_activity: string
}

interface InviteRow extends BaseRow {
  invite_id: string
  match_id: string
  days: number
  area: string | null
  from_name: string
}

function appUrl(): string {
  return (process.env.APP_URL?.trim() || 'https://n05aoego83.dev.ap-jt.com').replace(/\/$/, '')
}

function tbilisiHourKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tbilisi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00'
  const hour = get('hour') === '24' ? '00' : get('hour')
  return `${get('year')}-${get('month')}-${get('day')}T${hour}`
}

function prefers(row: BaseRow, key: keyof EmailPrefs): boolean {
  const prefs = row.email_prefs ?? {}
  return prefs[key] !== false
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function wrap(title: string, body: string, cta?: { href: string; label: string }): string {
  return [
    '<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#133a2d">',
    `<h2 style="margin:0 0 12px;font-size:18px">${escapeHtml(title)}</h2>`,
    `<div style="font-size:14px;line-height:1.6">${body}</div>`,
    cta
      ? `<p style="margin:24px 0 0"><a href="${cta.href}" style="display:inline-block;background:#133a2d;color:#fff;padding:12px 18px;border-radius:999px;text-decoration:none;font-size:14px">${escapeHtml(cta.label)}</a></p>`
      : '',
    '<p style="margin:24px 0 0;font-size:12px;color:#6b7280">CoFound Lab — იმუშავე ერთად სანამ პარტნიორობას აირჩევ.</p>',
    '</div>',
  ].join('')
}

async function rows<T>(admin: SupabaseClient, fn: string): Promise<T[]> {
  const { data, error } = await admin.rpc(fn)
  if (error) {
    console.error(`[scheduler] ${fn} failed:`, error.message)
    return []
  }
  return Array.isArray(data) ? (data as T[]) : []
}

export async function runScheduler(admin: SupabaseClient): Promise<SchedulerResult> {
  const key = `hourly:${tbilisiHourKey()}`

  if (!isMailConfigured) return { key, ran: false, emails: 0, failed: 0, skipped: 'mail_not_configured' }

  const { data: claimed, error } = await admin.rpc('claim_notification', { p_key: key })
  if (error) throw new Error(`claim_failed: ${error.message}`)
  if (claimed !== true) return { key, ran: false, emails: 0, failed: 0, skipped: 'already_ran' }

  // Swipe invitations older than 14 days become 'expired' (0009). Failure must not stop the emails.
  const expired = await admin.rpc('expire_invitations')
  if (expired.error) console.warn('[scheduler] expire_invitations failed:', expired.error.message)

  const base = appUrl()
  const [reminders, stress, inactive, invites] = await Promise.all([
    rows<ReminderRow>(admin, 'sched_task_reminders'),
    rows<StressRow>(admin, 'sched_stress_today'),
    rows<InactiveRow>(admin, 'sched_inactive_rooms'),
    rows<InviteRow>(admin, 'sched_stale_invites'),
  ])

  const jobs: Array<{ to: string; subject: string; html: string; text: string }> = []

  for (const row of reminders) {
    if (!row.user_email || !prefers(row, 'reminders')) continue
    const when = row.days_left === 1 ? 'ხვალ' : `${row.days_left} დღეში`
    const title = `შეხსენება: „${row.title}“ ${when}`
    jobs.push({
      to: row.user_email,
      subject: `${title} — ${row.sprint_name}`,
      html: wrap(
        title,
        `<p>გამარჯობა ${escapeHtml(row.user_name ?? '')},</p><p>„${escapeHtml(row.sprint_name)}“ პროექტში დავალების ვადა ${when} (${escapeHtml(row.due_date)}).</p>`,
        { href: `${base}/room/${row.sprint_id}`, label: 'გახსენი პროექტი' },
      ),
      text: `გამარჯობა ${row.user_name ?? ''}, დავალება „${row.title}“ — ვადა ${when} (${row.due_date}). ${base}/room/${row.sprint_id}`,
    })
  }

  for (const row of stress) {
    if (!row.user_email || !prefers(row, 'stress')) continue
    const title = 'დღეს სტრეს-მომენტია'
    jobs.push({
      to: row.user_email,
      subject: `${title} — ${row.sprint_name}`,
      html: wrap(
        title,
        `<p>გამარჯობა ${escapeHtml(row.user_name ?? '')},</p><p>„${escapeHtml(row.sprint_name)}“ პროექტში დღეს შუალედური შემოწმებაა${
          row.stress_moment ? ` (${escapeHtml(row.stress_moment)})` : ''
        }. ღიად ისაუბრეთ, რა მუშაობს და რა არა.</p>`,
        { href: `${base}/room/${row.sprint_id}`, label: 'გახსენი პროექტი' },
      ),
      text: `დღეს სტრეს-მომენტია პროექტში „${row.sprint_name}“. ${base}/room/${row.sprint_id}`,
    })
  }

  for (const row of inactive) {
    if (!row.user_email || !prefers(row, 'inactivity')) continue
    const title = 'პროექტი სამი დღეა ჩუმადაა'
    jobs.push({
      to: row.user_email,
      subject: `${title} — ${row.sprint_name}`,
      html: wrap(
        title,
        `<p>გამარჯობა ${escapeHtml(row.user_name ?? '')},</p><p>„${escapeHtml(row.sprint_name)}“ პროექტში 3 დღეა აქტივობა არ არის. დაწერეთ ერთმანეთს ან განაახლეთ დავალების სტატუსი.</p>`,
        { href: `${base}/room/${row.sprint_id}`, label: 'დაბრუნდი პროექტში' },
      ),
      text: `პროექტი „${row.sprint_name}“ 3 დღეა უმოქმედოა. ${base}/room/${row.sprint_id}`,
    })
  }

  for (const row of invites) {
    if (!row.user_email || !prefers(row, 'invites')) continue
    const title = 'მოწვევა ჯერ კიდევ ელოდება პასუხს'
    jobs.push({
      to: row.user_email,
      subject: `${title} — ${row.from_name}`,
      html: wrap(
        title,
        `<p>გამარჯობა ${escapeHtml(row.user_name ?? '')},</p><p>${escapeHtml(row.from_name)} მოგიწვია ${
          row.days
        }-დღიან საცდელ პროექტში${row.area ? ` (${escapeHtml(row.area)})` : ''}. მოწვევა 48 საათში იხურება.</p>`,
        { href: `${base}/chat/${row.match_id}`, label: 'ნახე მოწვევა' },
      ),
      text: `${row.from_name} მოგიწვია ${row.days}-დღიან პროექტში. ${base}/chat/${row.match_id}`,
    })
  }

  let emails = 0
  let failed = 0
  for (const job of jobs) {
    try {
      await sendMail({ to: job.to, subject: job.subject, html: job.html, text: job.text })
      emails += 1
    } catch (error) {
      failed += 1
      console.error('[scheduler] mail failed:', (error as Error).message)
    }
  }

  return { key, ran: true, emails, failed }
}
