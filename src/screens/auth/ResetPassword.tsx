import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { AuthScreen } from '../../components/AuthScreen'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { ErrorNote } from '../../components/ui/Notes'
import { supabase } from '../../lib/supabase'
import { authErrorText, classifyAuthError } from '../../lib/auth-errors'
import { t } from '../../i18n'

export function ResetPassword() {
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    if (!supabase) {
      setError(t('auth.error.not_configured'))
      return
    }
    if (password.length < 8) {
      setError(t('auth.error.password_short'))
      return
    }
    if (password !== repeat) {
      setError(t('auth.reset.mismatch'))
      return
    }

    setSubmitting(true)
    const { error: updateError } = await supabase.auth.updateUser({ password })
    setSubmitting(false)

    if (updateError) {
      setError(authErrorText(classifyAuthError(updateError)))
      return
    }

    navigate('/discover', { replace: true })
  }

  return (
    <AuthScreen title={t('auth.reset.title')} subtitle={t('auth.reset.subtitle')} backTo="/auth/signin">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        {error ? <ErrorNote>{error}</ErrorNote> : null}

        <Input
          label={t('auth.reset.new_password')}
          type="password"
          autoComplete="new-password"
          hint={t('auth.signup.password_hint')}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        <Input
          label={t('auth.reset.repeat')}
          type="password"
          autoComplete="new-password"
          value={repeat}
          onChange={(event) => setRepeat(event.target.value)}
          required
        />

        <Button type="submit" loading={submitting} disabled={submitting}>
          {t('auth.reset.submit')}
        </Button>
      </form>
    </AuthScreen>
  )
}
