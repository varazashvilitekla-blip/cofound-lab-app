import { useEffect, useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { AuthScreen } from '../../components/AuthScreen'
import { Button } from '../../components/ui/Button'
import { CodeInput } from '../../components/ui/CodeInput'
import { ErrorNote, NoticeNote } from '../../components/ui/Notes'
import { appUrl, supabase } from '../../lib/supabase'
import {
  CODE_LENGTH,
  MAX_CODE_ATTEMPTS,
  RESEND_COOLDOWN_SECONDS,
  recordCodeAttempt,
} from '../../lib/api'
import { authErrorText, classifyAuthError, isExpiredCodeError } from '../../lib/auth-errors'
import { t } from '../../i18n'

type VerifyMode = 'signup' | 'recovery'

interface VerifyState {
  email?: string
  mode?: VerifyMode
}

export function VerifyCode() {
  const navigate = useNavigate()
  const location = useLocation()
  const state = (location.state ?? {}) as VerifyState
  const email = state.email ?? ''
  const mode: VerifyMode = state.mode === 'recovery' ? 'recovery' : 'signup'

  const [code, setCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [resending, setResending] = useState(false)
  const [attemptsLeft, setAttemptsLeft] = useState(MAX_CODE_ATTEMPTS)
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const locked = attemptsLeft <= 0

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setInterval(() => setCooldown((seconds) => Math.max(0, seconds - 1)), 1000)
    return () => clearInterval(timer)
  }, [cooldown])

  if (!email) return <Navigate to="/auth/signin" replace />

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setNotice(null)

    if (!supabase) {
      setError(t('auth.error.not_configured'))
      return
    }
    if (code.length !== CODE_LENGTH) {
      setError(t('auth.verify.incomplete'))
      return
    }
    if (locked) {
      setError(t('auth.verify.locked'))
      return
    }

    setSubmitting(true)
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email,
      token: code,
      type: mode === 'recovery' ? 'recovery' : 'signup',
    })
    setSubmitting(false)

    if (!verifyError) {
      await recordCodeAttempt(email, 'success')
      navigate(mode === 'recovery' ? '/auth/reset-password' : '/onboarding', { replace: true })
      return
    }

    setCode('')

    if (isExpiredCodeError(verifyError)) {
      setError(t('auth.verify.expired'))
      return
    }

    const result = await recordCodeAttempt(email, 'wrong')
    const left = result.configured ? result.attempts_left : Math.max(0, attemptsLeft - 1)
    setAttemptsLeft(left)
    setError(left > 0 ? t('auth.verify.wrong', { n: left }) : t('auth.verify.locked'))
  }

  const handleResend = async () => {
    if (!supabase || cooldown > 0 || resending) return

    setError(null)
    setNotice(null)
    setResending(true)

    const { error: resendError } =
      mode === 'recovery'
        ? await supabase.auth.resetPasswordForEmail(email, {
            redirectTo: `${appUrl}/auth/callback?next=/auth/reset-password`,
          })
        : await supabase.auth.resend({ type: 'signup', email })

    setResending(false)

    if (resendError) {
      setError(authErrorText(classifyAuthError(resendError)))
      return
    }

    await recordCodeAttempt(email, 'reset')
    setAttemptsLeft(MAX_CODE_ATTEMPTS)
    setCode('')
    setNotice(t('auth.verify.resend_sent'))
    setCooldown(RESEND_COOLDOWN_SECONDS)
  }

  return (
    <AuthScreen
      title={t('auth.verify.title')}
      subtitle={t('auth.verify.sent_to', { email })}
      backTo={mode === 'recovery' ? '/auth/forgot-password' : '/auth/signup'}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {notice ? <NoticeNote>{notice}</NoticeNote> : null}

        <CodeInput
          value={code}
          onChange={setCode}
          disabled={submitting || locked}
          invalid={Boolean(error)}
          autoFocus
        />

        <p className="text-[12px] text-ink/55">{t('auth.verify.hint')}</p>

        <Button type="submit" loading={submitting} disabled={submitting || locked}>
          {t('auth.verify.submit')}
        </Button>

        <button
          type="button"
          onClick={handleResend}
          disabled={cooldown > 0 || resending}
          className="mx-auto min-h-tap text-[13px] font-medium text-brand underline underline-offset-4 disabled:text-ink/40 disabled:no-underline"
        >
          {cooldown > 0
            ? t('auth.verify.resend_in', { seconds: cooldown })
            : t('auth.verify.resend')}
        </button>
      </form>
    </AuthScreen>
  )
}
