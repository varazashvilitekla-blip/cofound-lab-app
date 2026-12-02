import type { ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
import { Compass, FolderKanban, Heart, MessageCircle, User } from 'lucide-react'
import { t, type TranslationKey } from '../i18n'
import { Logo } from './Logo'

interface TabDefinition {
  to: string
  labelKey: TranslationKey
  Icon: typeof Compass
}

const TABS: TabDefinition[] = [
  { to: '/discover', labelKey: 'tabs.discover', Icon: Compass },
  { to: '/matches', labelKey: 'tabs.matches', Icon: Heart },
  { to: '/chat', labelKey: 'tabs.chat', Icon: MessageCircle },
  { to: '/projects', labelKey: 'tabs.projects', Icon: FolderKanban },
  { to: '/me', labelKey: 'tabs.profile', Icon: User },
]

export interface TabBadges {
  matches?: number
  chat?: number
}

/** Icons only with badge dots, no labels — as in the spec. */
export function TabBar({ badges = {} }: { badges?: TabBadges }) {
  const { pathname } = useLocation()
  // Nested screens belong to a tab: a room is part of Projects, a thread part of Chat.
  const activeFor = (to: string, isActive: boolean) =>
    isActive ||
    (to === '/projects' && pathname.startsWith('/room/')) ||
    (to === '/chat' && pathname.startsWith('/chat/')) ||
    (to === '/me' && (pathname.startsWith('/profile') || pathname === '/settings'))

  return (
    <nav
      aria-label={t('nav.tabs')}
      className="shrink-0 border-t border-ink/10 bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
    >
      <ul className="flex items-stretch">
        {TABS.map(({ to, labelKey, Icon }) => {
          const count =
            labelKey === 'tabs.matches' ? badges.matches : labelKey === 'tabs.chat' ? badges.chat : 0

          return (
            <li key={to} className="flex-1">
              <NavLink
                to={to}
                aria-label={t(labelKey)}
                title={t(labelKey)}
                className={({ isActive }) =>
                  [
                    'relative flex min-h-tap flex-col items-center justify-center py-2.5',
                    activeFor(to, isActive) ? 'text-brand' : 'text-ink/70',
                  ].join(' ')
                }
              >
                <span className="relative">
                  <Icon aria-hidden className="size-6" strokeWidth={2} />
                  {count && count > 0 ? (
                    <span className="absolute -right-1 -top-1 size-2 rounded-full bg-accent ring-2 ring-bg" />
                  ) : null}
                </span>
              </NavLink>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

export function TopBar({ left, right }: { left?: ReactNode; right?: ReactNode }) {
  return (
    <header className="relative z-10 flex h-14 shrink-0 items-center justify-between border-b border-ink/10 bg-bg/90 px-2 backdrop-blur">
      <div className="flex min-w-tap items-center">{left}</div>
      <Link
        to="/discover"
        aria-label={t('brand.name')}
        className="absolute left-1/2 flex -translate-x-1/2 items-center"
      >
        <Logo size={30} wordmark />
      </Link>
      <div className="flex min-w-tap items-center justify-end">{right}</div>
    </header>
  )
}
