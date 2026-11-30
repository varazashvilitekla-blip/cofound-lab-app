import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { LogOut, Trash2 } from 'lucide-react'
import { useAuth } from '../context/AuthProvider'
import { useProfile } from '../context/ProfileProvider'
import { patchProfile } from '../lib/profile'
import { deleteAccount } from '../lib/agent'
import { t } from '../i18n'
import { SectionCard } from '../components/profile/fields'
import type { EmailPrefs } from '../lib/profile'

function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  disabled?: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">{label}</p>
        {hint ? <p className="mt-0.5 text-xs leading-relaxed text-muted">{hint}</p> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition disabled:opacity-40 ${
          checked ? 'bg-brand' : 'bg-brand/20'
        }`}
      >
        <span
          className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${
            checked ? 'left-[22px]' : 'left-0.5'
          }`}
        />
      </button>
    </div>
  )
}

export function Settings() {
  const { user, signOut } = useAuth()
  const { profile, setProfile } = useProfile()
  const navigate = useNavigate()

  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const prefs: EmailPrefs = profile?.email_prefs ?? { match: true, message: true, reminders: true }

  const update = async (patch: Record<string, unknown>, optimistic: () => void, revert: () => void) => {
    if (!user || !profile) return
    optimistic()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const saved = await patchProfile(user.id, patch)
      setProfile(saved)
      setNotice(t('settings.saved'))
    } catch (cause) {
      console.error(cause)
      revert()
      setError(t('settings.save_error'))
    } finally {
      setBusy(false)
    }
  }

  const setPref = (key: keyof EmailPrefs, value: boolean) => {
    const next = { ...prefs, [key]: value }
    void update(
      { email_prefs: next },
      () => setProfile({ ...profile!, email_prefs: next }),
      () => setProfile({ ...profile!, email_prefs: prefs }),
    )
  }

  const setFlag = (key: 'is_paused' | 'is_hidden' | 'show_traits', value: boolean) => {
    void update(
      { [key]: value },
      () => setProfile({ ...profile!, [key]: value }),
      () => setProfile({ ...profile! }),
    )
  }

  const onSignOut = async () => {
    await signOut()
    navigate('/', { replace: true })
  }

  const onDelete = async () => {
    setBusy(true)
    setError(null)
    try {
      await deleteAccount()
      await signOut()
      navigate('/', { replace: true })
    } catch (cause) {
      console.error(cause)
      setError(t('settings.delete_error'))
      setConfirmDelete(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4 px-5 pb-10 pt-4">
      <h1 className="text-lg font-semibold text-ink">{t('settings.title')}</h1>

      <SectionCard title={t('settings.email_prefs')}>
        <div className="divide-y divide-brand/10">
          <Toggle
            label={t('settings.pref_match')}
            hint={t('settings.pref_match_hint')}
            checked={prefs.match}
            disabled={busy || !profile}
            onChange={(value) => setPref('match', value)}
          />
          <Toggle
            label={t('settings.pref_message')}
            hint={t('settings.pref_message_hint')}
            checked={prefs.message}
            disabled={busy || !profile}
            onChange={(value) => setPref('message', value)}
          />
          <Toggle
            label={t('settings.pref_reminders')}
            hint={t('settings.pref_reminders_hint')}
            checked={prefs.reminders}
            disabled={busy || !profile}
            onChange={(value) => setPref('reminders', value)}
          />
        </div>
      </SectionCard>

      <SectionCard title={t('settings.privacy')}>
        <div className="divide-y divide-brand/10">
          <Toggle
            label={t('settings.pause')}
            hint={t('settings.pause_hint')}
            checked={profile?.is_paused ?? false}
            disabled={busy || !profile}
            onChange={(value) => setFlag('is_paused', value)}
          />
          <Toggle
            label={t('settings.hide')}
            hint={t('settings.hide_hint')}
            checked={profile?.is_hidden ?? false}
            disabled={busy || !profile}
            onChange={(value) => setFlag('is_hidden', value)}
          />
          <Toggle
            label={t('settings.show_traits')}
            hint={t('settings.show_traits_hint')}
            checked={profile?.show_traits ?? true}
            disabled={busy || !profile}
            onChange={(value) => setFlag('show_traits', value)}
          />
        </div>
      </SectionCard>

      {notice ? (
        <p className="rounded-2xl bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{notice}</p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-2xl bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      ) : null}

      <SectionCard title={t('settings.account')}>
        <p className="text-xs text-muted">{t('settings.account_email')}</p>
        <p className="truncate text-sm font-medium text-ink">{user?.email ?? '—'}</p>

        <button
          type="button"
          onClick={() => void onSignOut()}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full border border-brand/20 py-2.5 text-sm font-semibold text-brand"
        >
          <LogOut className="size-4" aria-hidden="true" />
          {t('common.sign_out')}
        </button>

        {confirmDelete ? (
          <div className="mt-3 rounded-2xl bg-red-50 p-3">
            <p className="text-xs leading-relaxed text-red-800">{t('settings.delete_confirm')}</p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => void onDelete()}
                disabled={busy}
                className="flex-1 rounded-full bg-red-600 py-2 text-xs font-semibold text-white disabled:opacity-60"
              >
                {t('settings.delete_yes')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="flex-1 rounded-full border border-red-300 py-2 text-xs font-semibold text-red-700"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-full py-2.5 text-sm font-medium text-red-600"
          >
            <Trash2 className="size-4" aria-hidden="true" />
            {t('settings.delete_account')}
          </button>
        )}
      </SectionCard>

      <SectionCard title={t('settings.legal')}>
        <div className="flex flex-col gap-2 text-sm">
          <Link className="text-brand underline" to="/legal/terms">
            {t('legal.terms')}
          </Link>
          <Link className="text-brand underline" to="/legal/privacy">
            {t('legal.privacy')}
          </Link>
        </div>
      </SectionCard>
    </div>
  )
}
