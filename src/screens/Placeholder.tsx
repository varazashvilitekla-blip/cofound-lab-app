import { Logo } from '../components/Logo'
import { Button } from '../components/ui/Button'
import { useAuth } from '../context/AuthProvider'
import { t, type TranslationKey } from '../i18n'

/**
 * Phase 1 placeholder for screens that arrive in later phases. Keeping the
 * routes live means navigation, the tab bar and session restore can be tested
 * end to end before the real screens exist.
 */
export function Placeholder({ titleKey }: { titleKey: TranslationKey }) {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-3 px-8 py-16 text-center">
      <Logo size={48} />
      <h1 className="text-[18px] font-semibold text-brand">{t(titleKey)}</h1>
      <p className="max-w-[18rem] text-[14px] leading-relaxed text-ink/60">{t('placeholder.body')}</p>
    </div>
  )
}

export function ProfilePlaceholder() {
  const { user, signOut } = useAuth()

  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 px-8 py-16 text-center">
      <Logo size={48} />
      <h1 className="text-[18px] font-semibold text-brand">{t('tabs.profile')}</h1>
      {user?.email ? <p className="text-[14px] text-ink/60">{user.email}</p> : null}
      <p className="max-w-[18rem] text-[14px] leading-relaxed text-ink/60">{t('placeholder.body')}</p>
      <Button variant="secondary" fullWidth={false} onClick={() => void signOut()}>
        {t('common.sign_out')}
      </Button>
    </div>
  )
}
