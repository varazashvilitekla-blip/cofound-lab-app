export const MAX_CODE_ATTEMPTS = 5
export const RESEND_COOLDOWN_SECONDS = 60
export const CODE_LENGTH = 6

export type AttemptOutcome = 'wrong' | 'reset' | 'success'

export interface AttemptResult {
  /** False when the server has no service-role key, so the client counts locally. */
  configured: boolean
  attempts_left: number
  locked: boolean
}

const FALLBACK: AttemptResult = {
  configured: false,
  attempts_left: MAX_CODE_ATTEMPTS,
  locked: false,
}

/**
 * Server-side attempt counter for the 6-digit email code.
 * The table lives in Supabase (otp_attempts) and is only reachable with the
 * service role key, so a client cannot reset its own counter.
 */
export async function recordCodeAttempt(
  email: string,
  outcome: AttemptOutcome,
): Promise<AttemptResult> {
  try {
    const response = await fetch('/api/auth/attempt', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, outcome }),
    })

    if (!response.ok) return FALLBACK

    const data = (await response.json()) as Partial<AttemptResult>
    if (typeof data.attempts_left !== 'number') return FALLBACK

    return {
      configured: Boolean(data.configured),
      attempts_left: data.attempts_left,
      locked: Boolean(data.locked),
    }
  } catch {
    return FALLBACK
  }
}
