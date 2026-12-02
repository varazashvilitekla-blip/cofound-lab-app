import { useState } from 'react'
import { Link } from 'react-router'
import { Pencil, Sparkles } from 'lucide-react'
import { useProfile } from '../context/ProfileProvider'
import { t } from '../i18n'
import { ProfileAssistant } from '../components/profile/ProfileAssistant'
import { ProfileHistorySection } from '../components/profile/ProfileHistory'
import { Avatar, SectionCard } from '../components/profile/fields'
import { normalizeDraft } from '../../shared/profile-schema'
import { ScreenSkeleton } from '../components/ui/Skeleton'

function Tag({ children }: { children: string }) {
  return (
    <span className="rounded-full bg-brand/8 px-3 py-1 text-xs font-medium text-brand">{children}</span>
  )
}

export function MyProfile() {
  const { profile, loading, error, setProfile } = useProfile()
  const [assistantOpen, setAssistantOpen] = useState(false)

  if (loading && !profile) {
    return <ScreenSkeleton rows={3} />
  }
  if (error) {
    return (
      <p role="alert" className="px-5 py-10 text-center text-sm text-red-600">
        {t('errors.load_failed')}
      </p>
    )
  }
  if (!profile) {
    return (
      <div className="px-5 py-10 text-center">
        <p className="text-sm text-muted">{t('profile.missing')}</p>
        <Link
          to="/onboarding"
          className="mt-4 inline-block rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white"
        >
          {t('onboarding.start')}
        </Link>
      </div>
    )
  }

  // Share of optional profile fields filled in; shown as a progress bar to nudge completion.
  const fields = [
    profile.photo_url,
    profile.bio,
    profile.skills.length > 0,
    profile.looking_for.length > 0,
    profile.interests.length > 0,
    profile.languages.length > 0,
    profile.linkedin || profile.portfolio,
    profile.city,
    profile.hours,
    profile.goal,
  ]
  const completion = Math.round((fields.filter(Boolean).length / fields.length) * 100)

  return (
    <div className="space-y-4 px-5 pb-8 pt-4">
      <div className="flex items-start gap-4">
        <Avatar name={profile.name} photoUrl={profile.photo_url} size={84} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold text-ink">{profile.name}</h1>
          <p className="text-sm text-muted">
            {[profile.role, profile.city].filter(Boolean).join(' · ')}
          </p>
          <p className="mt-1 text-xs text-muted">
            {profile.hours ? t('profile.hours_value', { hours: profile.hours }) : null}
            {profile.hours && profile.goal ? ' · ' : null}
            {profile.goal}
          </p>
        </div>
      </div>

      {profile.is_paused || profile.is_hidden ? (
        <p className="rounded-2xl bg-amber-50 px-3 py-2 text-xs text-amber-700">
          {profile.is_paused ? t('profile.paused_note') : t('profile.hidden_note')}
        </p>
      ) : null}

      {completion < 100 ? (
        <Link to="/profile/edit" className="block rounded-2xl bg-surface p-3 shadow-card">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-ink">{t('profile.completion', { percent: completion })}</span>
            <span className="font-semibold text-brand">{t('profile.completion_cta')}</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink/10">
            <div className="h-full rounded-full bg-brand" style={{ width: `${completion}%` }} />
          </div>
        </Link>
      ) : null}

      <div className="flex gap-2">
        <Link
          to="/profile/edit"
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-brand/20 py-2.5 text-sm font-semibold text-brand"
        >
          <Pencil className="size-4" aria-hidden="true" />
          {t('profile.edit')}
        </Link>
        <button
          type="button"
          onClick={() => setAssistantOpen(true)}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-brand py-2.5 text-sm font-semibold text-white"
        >
          <Sparkles className="size-4" aria-hidden="true" />
          {t('profile.improve')}
        </button>
      </div>

      <SectionCard title={t('profile.about')}>
        {profile.bio ? (
          <p className="text-sm leading-relaxed text-ink">{profile.bio}</p>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-ink/70">{t('profile.no_bio_short')}</p>
            <Link to="/profile/edit" className="shrink-0 rounded-full bg-brand px-3 py-1.5 text-xs font-semibold text-bg">
              {t('profile.add_bio')}
            </Link>
          </div>
        )}
        {profile.ai_summary ? (
          <p className="mt-3 rounded-2xl bg-brand/5 px-3 py-2 text-xs leading-relaxed text-muted">
            <span className="font-semibold text-brand">{t('profile.ai_summary')}: </span>
            {profile.ai_summary}
          </p>
        ) : null}
      </SectionCard>

      <SectionCard title={t('profile.skills')}>
        <div className="flex flex-wrap gap-2">
          {profile.skills.length ? (
            profile.skills.map((skill) => <Tag key={skill}>{skill}</Tag>)
          ) : (
            <p className="text-xs text-muted">{t('profile.none_yet')}</p>
          )}
        </div>
      </SectionCard>

      <SectionCard title={t('profile.looking_for')}>
        <div className="flex flex-wrap gap-2">
          {profile.looking_for.length ? (
            profile.looking_for.map((role) => <Tag key={role}>{role}</Tag>)
          ) : (
            <p className="text-xs text-muted">{t('profile.none_yet')}</p>
          )}
        </div>
      </SectionCard>

      {profile.interests.length ? (
        <SectionCard title={t('profile.interests')}>
          <div className="flex flex-wrap gap-2">
            {profile.interests.map((interest) => (
              <Tag key={interest}>{interest}</Tag>
            ))}
          </div>
        </SectionCard>
      ) : null}

      {profile.languages.length ? (
        <SectionCard title={t('profile.languages')}>
          <p className="text-sm text-ink">{profile.languages.join(', ')}</p>
        </SectionCard>
      ) : null}

      {profile.linkedin || profile.portfolio ? (
        <SectionCard title={t('profile.links')}>
          <div className="space-y-1 text-sm">
            {profile.linkedin ? (
              <a className="block truncate text-brand underline" href={profile.linkedin} target="_blank" rel="noreferrer">
                LinkedIn
              </a>
            ) : null}
            {profile.portfolio ? (
              <a className="block truncate text-brand underline" href={profile.portfolio} target="_blank" rel="noreferrer">
                {t('profile.portfolio')}
              </a>
            ) : null}
          </div>
        </SectionCard>
      ) : null}

      <ProfileHistorySection userId={profile.id} isSelf />


      <ProfileAssistant
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        draft={normalizeDraft(profile)}
        onApply={() => undefined}
        onSaved={(saved) => {
          setProfile(saved)
          setAssistantOpen(false)
        }}
      />
    </div>
  )
}
