import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { AuthScreen } from '../../components/AuthScreen'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { ErrorNote } from '../../components/ui/Notes'
import { appUrl, supabase } from '../../lib/supabase'
import { authErrorText, classifyAuthError } from '../../lib/auth-errors'
import { t } from '../../i18n'

export function ForgotPassword() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    if (!supabase) {
      setError(t('auth.error.not_configured'))
      return
    }

    setSubmitting(true)
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${appUrl}/auth/callback?next=/auth/reset-password`,
    })
    setSubmitting(false)

    if (resetError) {
      setError(authErrorText(classifyAuthError(resetError)))
      return
    }

    navigate('/auth/verify', { state: { email: email.trim(), mode: 'recovery' } })
  }

  return (
    <AuthScreen title={t('auth.forgot.title')} subtitle={t('auth.forgot.subtitle')} backTo="/auth/signin">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        {error ? <ErrorNote>{error}</ErrorNote> : null}

        <Input
          label={t('common.email')}
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />

        <Button type="submit" loading={submitting} disabled={submitting}>
          {t('auth.forgot.submit')}
        </Button>
      </form>
    </AuthScreen>
  )
}
