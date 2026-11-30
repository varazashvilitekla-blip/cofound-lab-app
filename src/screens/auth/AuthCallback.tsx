import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import { Button } from '../../components/ui/Button'
import { ErrorNote } from '../../components/ui/Notes'
import { Splash } from '../../components/Splash'
import { useAuth } from '../../context/AuthProvider'
import { t } from '../../i18n'

/**
 * Landing point for Google OAuth and for email links.
 * The Supabase client detects the session in the URL (PKCE) and the auth
 * provider publishes it, so this screen only has to wait and route onwards.
 */
export function AuthCallback() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const next = searchParams.get('next') ?? '/onboarding'
  const { session, loading } = useAuth()
  const [graceElapsed, setGraceElapsed] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setGraceElapsed(true), 6000)
    return () => clearTimeout(timer)
  }, [])

  if (session) return <Navigate to={next} replace />

  if (loading || !graceElapsed) {
    return <Splash label={t('auth.callback.working')} />
  }

  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <ErrorNote>{t('auth.callback.failed')}</ErrorNote>
      <Button onClick={() => navigate('/', { replace: true })}>{t('common.try_again')}</Button>
    </section>
  )
}
