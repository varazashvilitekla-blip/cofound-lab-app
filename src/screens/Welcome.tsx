import { useState } from 'react'
import { Link } from 'react-router'
import { Logo } from '../components/Logo'
import { Button } from '../components/ui/Button'
import { ErrorNote } from '../components/ui/Notes'
import { authCallbackUrl, supabase } from '../lib/supabase'
import { authErrorText, classifyAuthError } from '../lib/auth-errors'
import { t } from '../i18n'

function GoogleMark() {
  return (
    <span
      aria-hidden
      className="grid size-5 place-items-center rounded-full bg-ink text-[11px] font-bold text-bg"
    >
      G
    </span>
  )
}

export function Welcome() {
  const [googleLoading, setGoogleLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleGoogle = async () => {
    setError(null)
    if (!supabase) {
      setError(t('auth.error.not_configured'))
      return
    }

    setGoogleLoading(true)
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: authCallbackUrl },
    })

    if (oauthError) {
      setGoogleLoading(false)
      setError(authErrorText(classifyAuthError(oauthError)))
    }
  }

  return (
    <section className="gradient-brand flex flex-1 flex-col justify-between px-6 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-[calc(env(safe-area-inset-top)+2rem)] text-bg">
      <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
        <Logo size={96} variant="light" />
        <div>
          <h1 className="text-[32px] font-bold leading-none tracking-tight">{t('brand.name')}</h1>
          <p className="mx-auto mt-4 max-w-[17rem] text-[15px] leading-relaxed text-bg/85">
            {t('brand.value_prop')}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Button
          variant="onDark"
          onClick={handleGoogle}
          loading={googleLoading}
          icon={googleLoading ? undefined : <GoogleMark />}
        >
          {googleLoading ? t('auth.google_loading') : t('welcome.google')}
        </Button>
        <Link to="/auth/signup" className="block">
          <Button variant="outlineOnDark" type="button">
            {t('welcome.email')}
          </Button>
        </Link>
        <p className="pt-1 text-center text-[14px] text-bg/80">
          {t('welcome.have_account')}{' '}
          <Link
            to="/auth/signin"
            className="font-semibold text-bg underline underline-offset-4"
          >
            {t('welcome.signin_link')}
          </Link>
        </p>
      </div>

      <footer className="mt-6 flex justify-center gap-5 text-[12px] text-bg/60">
        <Link to="/rules" className="underline underline-offset-4">
          {t('welcome.rules')}
        </Link>
        <Link to="/privacy" className="underline underline-offset-4">
          {t('welcome.privacy')}
        </Link>
      </footer>
    </section>
  )
}
