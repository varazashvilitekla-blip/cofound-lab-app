/**
 * Invitation emails (migration 0009).
 *
 * The swipe itself is a database RPC, so the browser asks the server to send
 * the mail afterwards. Both handlers re-check ownership with the service-role
 * client: the caller must be the swiper (delivery) or the invitee of an
 * accepted invitation (acceptance). `email_prefs.match` is honoured — an
 * invitation is a match-intent, so it uses the same opt-out as matches.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { isMailConfigured, sendMail } from './mailer'

export interface InviteMailResult {
  sent: boolean
  reason?: 'mail_not_configured' | 'not_found' | 'forbidden' | 'opted_out' | 'send_failed'
}

interface SwipeRow {
  id: string
  swiper: string
  target: string
  action: string
  note: string | null
  status: string
}

interface PersonRow {
  id: string
  name: string | null
  role: string | null
  email: string | null
  email_prefs: Record<string, unknown> | null
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function wantsMatchEmail(person: PersonRow): boolean {
  const prefs = person.email_prefs ?? {}
  return prefs.match !== false
}

function who(person: PersonRow): string {
  return person.name?.trim() || 'მომხმარებელი'
}

function roleLine(person: PersonRow): string {
  return person.role?.trim() ? ` · ${escapeHtml(person.role.trim())}` : ''
}

export async function sendInviteReceivedEmail(
  admin: SupabaseClient,
  callerId: string,
  inviteId: string,
  appUrl: string,
): Promise<InviteMailResult> {
  if (!isMailConfigured()) return { sent: false, reason: 'mail_not_configured' }

  const { data: swipe } = await admin
    .from('swipes')
    .select('id, swiper, target, action, note, status')
    .eq('id', inviteId)
    .maybeSingle<SwipeRow>()

  if (!swipe) return { sent: false, reason: 'not_found' }
  // Only the inviter may trigger this email, and only while it is open.
  if (swipe.swiper !== callerId) return { sent: false, reason: 'forbidden' }
  if (swipe.status !== 'pending' || swipe.action === 'pass') {
    return { sent: false, reason: 'not_found' }
  }

  const { data: people } = await admin
    .from('profiles')
    .select('id, name, role, email, email_prefs')
    .in('id', [swipe.swiper, swipe.target])

  const rows = (people ?? []) as PersonRow[]
  const inviter = rows.find((row) => row.id === swipe.swiper)
  const invitee = rows.find((row) => row.id === swipe.target)

  if (!inviter || !invitee?.email) return { sent: false, reason: 'not_found' }
  if (!wantsMatchEmail(invitee)) return { sent: false, reason: 'opted_out' }

  const note = swipe.note?.trim()
  const link = `${appUrl || ''}/matches`
  const subject = `${who(inviter)}-მ გამოგიგზავნა მოწვევა`
  const text = [
    `გამარჯობა ${who(invitee)},`,
    '',
    `${who(inviter)}${inviter.role ? ` (${inviter.role})` : ''} გინდა ერთად იმუშაოთ.`,
    note ? `შენიშვნა: ${note}` : '',
    '',
    `მოწვევას უპასუხე აპში, "მატჩები" გვერდზე: ${link}`,
    'მოწვევა 14 დღეში ამოიწურება.',
  ]
    .filter((line) => line !== '')
    .join('\n')

  const html = `
    <div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;line-height:1.55;color:#1f2937">
      <p>გამარჯობა ${escapeHtml(who(invitee))},</p>
      <p><strong>${escapeHtml(who(inviter))}</strong>${roleLine(inviter)} გინდა ერთად იმუშაოთ.</p>
      ${note ? `<blockquote style="margin:12px 0;padding:8px 12px;border-left:3px solid #6d28d9;background:#f5f3ff">${escapeHtml(note)}</blockquote>` : ''}
      <p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 16px;border-radius:999px;background:#6d28d9;color:#fff;text-decoration:none">მოწვევის ნახვა</a></p>
      <p style="color:#6b7280;font-size:13px">მოწვევა 14 დღეში ამოიწურება. თუ არ გინდა მსგავსი შეტყობინებები, გამორთე ის პარამეტრებში.</p>
    </div>`

  const result = await sendMail({ to: invitee.email, subject, html, text })
  return result.sent
    ? { sent: true }
    : { sent: false, reason: result.reason === 'send_failed' ? 'send_failed' : 'mail_not_configured' }
}

export async function sendInviteAcceptedEmail(
  admin: SupabaseClient,
  callerId: string,
  inviteId: string,
  appUrl: string,
): Promise<InviteMailResult> {
  if (!isMailConfigured()) return { sent: false, reason: 'mail_not_configured' }

  const { data: swipe } = await admin
    .from('swipes')
    .select('id, swiper, target, action, note, status')
    .eq('id', inviteId)
    .maybeSingle<SwipeRow>()

  if (!swipe) return { sent: false, reason: 'not_found' }
  // Only the invitee, and only once the invitation is actually accepted.
  if (swipe.target !== callerId) return { sent: false, reason: 'forbidden' }
  if (swipe.status !== 'accepted') return { sent: false, reason: 'not_found' }

  const { data: people } = await admin
    .from('profiles')
    .select('id, name, role, email, email_prefs')
    .in('id', [swipe.swiper, swipe.target])

  const rows = (people ?? []) as PersonRow[]
  const inviter = rows.find((row) => row.id === swipe.swiper)
  const invitee = rows.find((row) => row.id === swipe.target)

  if (!inviter?.email || !invitee) return { sent: false, reason: 'not_found' }
  if (!wantsMatchEmail(inviter)) return { sent: false, reason: 'opted_out' }

  const link = `${appUrl || ''}/matches`
  const subject = `${who(invitee)}-მ მიიღო შენი მოწვევა`
  const text = [
    `გამარჯობა ${who(inviter)},`,
    '',
    `${who(invitee)}${invitee.role ? ` (${invitee.role})` : ''} მიიღო შენი მოწვევა — თქვენ დაკავშირებული ხართ.`,
    '',
    `მისწერე აქ: ${link}`,
  ].join('\n')

  const html = `
    <div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;line-height:1.55;color:#1f2937">
      <p>გამარჯობა ${escapeHtml(who(inviter))},</p>
      <p><strong>${escapeHtml(who(invitee))}</strong>${roleLine(invitee)} მიიღო შენი მოწვევა — თქვენ დაკავშირებული ხართ.</p>
      <p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 16px;border-radius:999px;background:#6d28d9;color:#fff;text-decoration:none">მისწერე ახლა</a></p>
    </div>`

  const result = await sendMail({ to: inviter.email, subject, html, text })
  return result.sent
    ? { sent: true }
    : { sent: false, reason: result.reason === 'send_failed' ? 'send_failed' : 'mail_not_configured' }
}
