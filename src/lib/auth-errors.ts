import { t } from '../i18n'

export interface AuthErrorLike {
  message?: string
  code?: string
  status?: number
}

export type AuthErrorKind =
  | 'unverified'
  | 'credentials'
  | 'rate_limit'
  | 'network'
  | 'password_short'
  | 'email_invalid'
  | 'exists'
  | 'generic'

/** Map a Supabase auth error onto a small set of UI cases. */
export function classifyAuthError(error: unknown): AuthErrorKind {
  const candidate = (error ?? {}) as AuthErrorLike
  const message = (candidate.message ?? '').toLowerCase()
  const code = (candidate.code ?? '').toLowerCase()

  if (message.includes('failed to fetch') || message.includes('networkerror')) return 'network'
  if (candidate.status === 429 || message.includes('rate limit') || message.includes('too many')) {
    return 'rate_limit'
  }
  if (code === 'email_not_confirmed' || message.includes('not confirmed')) return 'unverified'
  if (message.includes('invalid login credentials')) return 'credentials'
  if (message.includes('already registered') || message.includes('user already exists')) return 'exists'
  if (message.includes('password') && message.includes('least')) return 'password_short'
  if (message.includes('invalid email') || (message.includes('email') && message.includes('invalid'))) {
    return 'email_invalid'
  }

  return 'generic'
}

export function authErrorText(kind: AuthErrorKind): string {
  switch (kind) {
    case 'unverified':
      return t('auth.error.unverified')
    case 'credentials':
      return t('auth.signin.error_credentials')
    case 'rate_limit':
      return t('auth.error.rate_limit')
    case 'network':
      return t('auth.error.network')
    case 'password_short':
      return t('auth.error.password_short')
    case 'email_invalid':
      return t('auth.error.email_invalid')
    case 'exists':
      return t('auth.signup.error_exists')
    default:
      return t('auth.error.generic')
  }
}

/** True when a verifyOtp error means the 6-digit code expired. */
export function isExpiredCodeError(error: unknown): boolean {
  const candidate = (error ?? {}) as AuthErrorLike
  const code = (candidate.code ?? '').toLowerCase()
  const message = (candidate.message ?? '').toLowerCase()
  return code === 'otp_expired' || message.includes('expired')
}
