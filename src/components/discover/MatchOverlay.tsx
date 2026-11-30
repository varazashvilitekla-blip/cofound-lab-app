import { useNavigate } from 'react-router'
import { t } from '../../i18n'
import type { Profile } from '../../lib/profile'
import { Avatar } from '../Avatar'
import { Button } from '../ui/Button'

/** Full-screen "it's a match" moment shown right after a mutual like. */
export function MatchOverlay({
  me,
  other,
  matchId,
  onClose,
}: {
  me: Profile | null
  other: Profile
  matchId: string
  onClose: () => void
}) {
  const navigate = useNavigate()

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('match.title')}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-brand px-6 text-center text-bg"
    >
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">{t('match.title')}</h1>
        <p className="mt-2 text-sm text-bg/80">{t('match.body')}</p>
      </div>

      <div className="flex items-center gap-3">
        {me ? <Avatar profile={me} size={88} className="ring-4 ring-bg/25" /> : null}
        <span aria-hidden className="text-2xl">
          ♥
        </span>
        <Avatar profile={other} size={88} className="ring-4 ring-bg/25" />
      </div>

      <p className="text-lg font-semibold">{other.name}</p>

      <div className="w-full max-w-xs space-y-2">
        <Button
          variant="onDark"
          onClick={() => {
            onClose()
            navigate(`/chat/${matchId}`)
          }}
        >
          {t('match.message')}
        </Button>
        <Button variant="outlineOnDark" onClick={onClose}>
          {t('match.keep_searching')}
        </Button>
      </div>
    </div>
  )
}
