import nodemailer, { type Transporter } from 'nodemailer'

const host = process.env.SMTP_HOST?.trim() ?? ''
const port = Number(process.env.SMTP_PORT ?? 465)
const user = process.env.SMTP_USER?.trim() ?? ''
const pass = process.env.SMTP_PASS?.trim() ?? ''

export const emailFrom = process.env.EMAIL_FROM?.trim() || user

/** Gmail SMTP (smtp.gmail.com:465) with an App Password, per the spec update. */
export const isMailConfigured = Boolean(host && user && pass)

let transporter: Transporter | null = null

function getTransporter(): Transporter | null {
  if (!isMailConfigured) return null
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    })
  }
  return transporter
}

export interface MailMessage {
  to: string
  subject: string
  html: string
  text?: string
}

export interface MailResult {
  sent: boolean
  reason?: 'smtp_not_configured' | 'send_failed'
}

/**
 * Sends one email. Never throws: notification failures must not break a
 * request. Phase 4 uses this for reminders and notifications.
 */
export async function sendMail(message: MailMessage): Promise<MailResult> {
  const mailer = getTransporter()
  if (!mailer) return { sent: false, reason: 'smtp_not_configured' }

  try {
    await mailer.sendMail({ from: emailFrom, ...message })
    return { sent: true }
  } catch (error) {
    console.error('[mailer] send failed:', (error as Error).message)
    return { sent: false, reason: 'send_failed' }
  }
}
