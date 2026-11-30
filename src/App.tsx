import { Navigate, Outlet, Route, Routes } from 'react-router'
import { Bell, Settings } from 'lucide-react'
import { PhoneFrame } from './components/PhoneFrame'
import { Splash } from './components/Splash'
import { TabBar, TopBar } from './components/TabBar'
import { IconButton } from './components/ui/IconButton'
import { useAuth } from './context/AuthProvider'
import { Welcome } from './screens/Welcome'
import { SignUp } from './screens/auth/SignUp'
import { SignIn } from './screens/auth/SignIn'
import { VerifyCode } from './screens/auth/VerifyCode'
import { ForgotPassword } from './screens/auth/ForgotPassword'
import { ResetPassword } from './screens/auth/ResetPassword'
import { AuthCallback } from './screens/auth/AuthCallback'
import { LegalPage } from './screens/LegalPage'
import { Placeholder, ProfilePlaceholder } from './screens/Placeholder'
import { t } from './i18n'

/** Signed-in shell: top bar, scrollable content, bottom tab bar. */
function ProtectedShell() {
  const { session, loading } = useAuth()

  if (loading) return <Splash />
  if (!session) return <Navigate to="/" replace />

  return (
    <>
      <TopBar
        left={
          <IconButton label={t('nav.notifications')}>
            <Bell aria-hidden className="size-5" />
          </IconButton>
        }
        right={
          <IconButton label={t('nav.settings')}>
            <Settings aria-hidden className="size-5" />
          </IconButton>
        }
      />
      <main className="flex-1 overflow-y-auto">
        <Outlet />
      </main>
      <TabBar />
    </>
  )
}

export function App() {
  return (
    <PhoneFrame>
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
          <Route path="/onboarding" element={<Placeholder titleKey="placeholder.onboarding" />} />
          <Route path="/discover" element={<Placeholder titleKey="tabs.discover" />} />
          <Route path="/matches" element={<Placeholder titleKey="tabs.matches" />} />
          <Route path="/chat" element={<Placeholder titleKey="tabs.chat" />} />
          <Route path="/projects" element={<Placeholder titleKey="tabs.projects" />} />
          <Route path="/me" element={<ProfilePlaceholder />} />
          <Route path="/notifications" element={<Placeholder titleKey="placeholder.notifications" />} />
          <Route path="/settings" element={<Placeholder titleKey="placeholder.settings" />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </PhoneFrame>
  )
}
