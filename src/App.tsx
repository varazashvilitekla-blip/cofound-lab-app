import { useEffect, useState } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router'
import { fetchNotifications } from './lib/reviews'
import { Bell, Settings as SettingsIcon } from 'lucide-react'
import { PhoneFrame } from './components/PhoneFrame'
import { Splash } from './components/Splash'
import { TabBar, TopBar } from './components/TabBar'
import { IconButton } from './components/ui/IconButton'
import { useAuth } from './context/AuthProvider'
import { fetchIncomingInvitations, subscribeToInvitations } from './lib/invitations'
import { Welcome } from './screens/Welcome'
import { SignUp } from './screens/auth/SignUp'
import { SignIn } from './screens/auth/SignIn'
import { VerifyCode } from './screens/auth/VerifyCode'
import { ForgotPassword } from './screens/auth/ForgotPassword'
import { ResetPassword } from './screens/auth/ResetPassword'
import { AuthCallback } from './screens/auth/AuthCallback'
import { LegalPage } from './screens/LegalPage'
import { Notifications } from './screens/Notifications'
import { Review } from './screens/Review'
import { Projects } from './screens/Projects'
import { Room } from './screens/Room'
import { Discover } from './screens/Discover'
import { Matches } from './screens/Matches'
import { Chat } from './screens/Chat'
import { ChatThread } from './screens/ChatThread'
import { Onboarding } from './screens/Onboarding'
import { MyProfile } from './screens/MyProfile'
import { ProfileEdit } from './screens/ProfileEdit'
import { Settings } from './screens/Settings'
import { ProfileProvider, useProfile } from './context/ProfileProvider'
import { t } from './i18n'
import { ScreenSkeleton } from './components/ui/Skeleton'

/** Signed-in shell: top bar, scrollable content, bottom tab bar. */
function ProtectedShell() {
  const { session, loading } = useAuth()
  const navigate = useNavigate()
  const [invites, setInvites] = useState(0)
  const [unread, setUnread] = useState(0)
  const { pathname } = useLocation()

  // Unread notifications light up the bell; re-check on every navigation.
  useEffect(() => {
    if (!session) return
    let alive = true
    fetchNotifications()
      .then((rows) => {
        if (alive) setUnread(rows.filter((row) => !row.read_at).length)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [session, pathname])

  // Pending invitations drive the badge on the Matches tab, live.
  useEffect(() => {
    if (!session) return
    let alive = true
    const refresh = () => {
      fetchIncomingInvitations()
        .then((rows) => {
          if (alive) setInvites(rows.length)
        })
        .catch(() => undefined)
    }
    refresh()
    const stop = subscribeToInvitations(refresh)
    return () => {
      alive = false
      stop()
    }
  }, [session])

  if (!loading && !session) return <Navigate to="/" replace />

  // Keep the top bar and tab bar on screen while auth resolves; only the content waits.
  return (
    <>
      <TopBar
        left={
          <IconButton label={t('nav.notifications')} onClick={() => navigate('/notifications')}>
            <span className="relative">
              <Bell aria-hidden className="size-5" />
              {unread > 0 && pathname !== '/notifications' ? (
                <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-accent ring-2 ring-bg" />
              ) : null}
            </span>
          </IconButton>
        }
        right={
          <IconButton label={t('nav.settings')} onClick={() => navigate('/settings')}>
            <SettingsIcon aria-hidden className="size-5" />
          </IconButton>
        }
      />
      <main className="flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        {loading ? <ScreenSkeleton /> : <Outlet />}
      </main>
      <TabBar badges={{ matches: invites }} />
    </>
  )
}

/** Tab routes require a completed profile; otherwise onboarding takes over. */
function RequireProfile() {
  const { profile, loading, error, refresh } = useProfile()

  // A background refresh must not blank the screen: keep showing the current page.
  if (loading && !profile) return <ScreenSkeleton />
  if (error) {
    return (
      <div className="grid h-full place-items-center px-6 text-center">
        <div>
          <p role="alert" className="text-sm text-red-600">
            {t('errors.load_failed')}
          </p>
          <button
            type="button"
            onClick={() => void refresh()}
            className="mt-3 rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white"
          >
            {t('common.try_again')}
          </button>
        </div>
      </div>
    )
  }
  if (!profile?.is_complete) return <Navigate to="/onboarding" replace />
  return <Outlet />
}

/** A completed profile skips onboarding. */
function OnboardingRoute() {
  const { profile, loading } = useProfile()
  if (loading) return <Splash />
  if (profile?.is_complete) return <Navigate to="/discover" replace />
  return <Onboarding />
}

export function App() {
  return (
    <PhoneFrame>
      <ProfileProvider>
        <Routes>
        <Route path="/" element={<Welcome />} />
        <Route path="/auth/signup" element={<SignUp />} />
        <Route path="/auth/signin" element={<SignIn />} />
        <Route path="/auth/verify" element={<VerifyCode />} />
        <Route path="/auth/forgot-password" element={<ForgotPassword />} />
        <Route path="/auth/reset-password" element={<ResetPassword />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="/rules" element={<LegalPage kind="rules" />} />
        <Route path="/privacy" element={<LegalPage kind="privacy" />} />

          <Route element={<ProtectedShell />}>
            <Route path="/onboarding" element={<OnboardingRoute />} />
            <Route element={<RequireProfile />}>
              <Route path="/discover" element={<Discover />} />
              <Route path="/matches" element={<Matches />} />
              <Route path="/chat" element={<Chat />} />
              <Route path="/chat/:matchId" element={<ChatThread />} />
              <Route path="/projects" element={<Projects />} />
              <Route path="/room/:roomId" element={<Room />} />
              <Route path="/room/:roomId/review" element={<Review />} />
              <Route path="/me" element={<MyProfile />} />
              <Route path="/profile" element={<MyProfile />} />
              <Route path="/profile/edit" element={<ProfileEdit />} />
              <Route path="/notifications" element={<Notifications />} />
              <Route path="/settings" element={<Settings />} />
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ProfileProvider>
    </PhoneFrame>
  )
}
