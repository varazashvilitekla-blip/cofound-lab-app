import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Eye, EyeOff } from 'lucide-react'
import { AuthScreen } from '../../components/AuthScreen'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { ErrorNote } from '../../components/ui/Notes'
import { appUrl, supabase } from '../../lib/supabase'
import { authErrorText, classifyAuthError } from '../../lib/auth-errors'
import { t } from '../../i18n'

export function SignUp() {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [accepted, setAccepted] = useState(false)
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
    if (!accepted) {
      setError(t('auth.signup.terms_required'))
      return
    }

    setSubmitting(true)
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { name: name.trim() },
        emailRedirectTo: `${appUrl}/auth/callback`,
      },
    })
    setSubmitting(false)

    if (signUpError) {
      setError(authErrorText(classifyAuthError(signUpError)))
      return
    }

    // Supabase returns a user with no identities when the address already exists,
    // instead of throwing, so that accounts cannot be enumerated.
    if (data.user && (data.user.identities?.length ?? 0) === 0) {
      setError(t('auth.signup.error_exists'))
      return
    }

    navigate('/auth/verify', { state: { email: email.trim(), mode: 'signup' } })
  }

  return (
    <AuthScreen
      title={t('auth.signup.title')}
      subtitle={t('auth.signup.subtitle')}
      backTo="/"
      footer={
        <p className="text-center text-[14px] text-ink/60">
          {t('auth.signup.have_account')}{' '}
          <Link to="/auth/signin" className="font-semibold text-brand underline underline-offset-4">
            {t('auth.signup.signin_link')}
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        {error ? <ErrorNote>{error}</ErrorNote> : null}

        <Input
          label={t('auth.signup.name_label')}
          placeholder={t('auth.signup.name_placeholder')}
          autoComplete="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
        />
        <Input
          label={t('auth.signup.email_label')}
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
        <Input
          label={t('auth.signup.password_label')}
          type={showPassword ? 'text' : 'password'}
          autoComplete="new-password"
          hint={t('auth.signup.password_hint')}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          trailing={
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? t('auth.password.hide') : t('auth.password.show')}
              className="grid size-10 place-items-center rounded-full text-ink/70"
            >
              {showPassword ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
            </button>
          }
        />

        <label className="flex items-start gap-2.5 text-[13px] leading-snug text-ink/70">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(event) => setAccepted(event.target.checked)}
            aria-label={t('auth.signup.terms')}
            className="mt-0.5 size-4 shrink-0 accent-brand"
          />
          <span>
            {t('auth.signup.terms_prefix')}{' '}
            <Link to="/rules" className="font-medium text-brand underline underline-offset-2">
              {t('rules.title')}
            </Link>{' '}
            {t('auth.signup.terms_and')}{' '}
            <Link to="/privacy" className="font-medium text-brand underline underline-offset-2">
              {t('privacy.title')}
            </Link>
          </span>
        </label>

        <Button type="submit" loading={submitting} disabled={submitting}>
          {t('auth.signup.submit')}
        </Button>
      </form>
    </AuthScreen>
  )
}
