import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Eye, EyeOff } from 'lucide-react'
import { AuthScreen } from '../../components/AuthScreen'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { ErrorNote } from '../../components/ui/Notes'
import { supabase } from '../../lib/supabase'
import { authErrorText, classifyAuthError } from '../../lib/auth-errors'
import { t } from '../../i18n'

export function SignIn() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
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
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })
    setSubmitting(false)

    if (signInError) {
      const kind = classifyAuthError(signInError)
      if (kind === 'unverified') {
        // Unconfirmed account: send a fresh code and open the verify screen.
        await supabase.auth.resend({ type: 'signup', email: email.trim() })
        navigate('/auth/verify', { state: { email: email.trim(), mode: 'signup' } })
        return
      }
      setError(authErrorText(kind))
      return
    }

    if (data.session) navigate('/discover', { replace: true })
  }

  return (
    <AuthScreen
      title={t('auth.signin.title')}
      subtitle={t('auth.signin.subtitle')}
      backTo="/"
      footer={
        <p className="text-center text-[14px] text-ink/60">
          {t('auth.signin.no_account')}{' '}
          <Link to="/auth/signup" className="font-semibold text-brand underline underline-offset-4">
            {t('auth.signin.signup_link')}
          </Link>
        </p>
      }
    >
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
        <Input
          label={t('common.password')}
          type={showPassword ? 'text' : 'password'}
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          trailing={
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? t('auth.password.hide') : t('auth.password.show')}
              className="grid size-10 place-items-center rounded-full text-ink/50"
            >
              {showPassword ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
            </button>
          }
        />

        <Link
          to="/auth/forgot-password"
          className="-mt-1 w-fit text-[13px] font-medium text-brand underline underline-offset-2"
        >
          {t('auth.signin.forgot')}
        </Link>

        <Button type="submit" loading={submitting} disabled={submitting}>
          {t('auth.signin.submit')}
        </Button>
      </form>
    </AuthScreen>
  )
}
