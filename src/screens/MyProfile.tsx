import { useState } from 'react'
import { Link } from 'react-router'
import { Pencil, Sparkles } from 'lucide-react'
import { useProfile } from '../context/ProfileProvider'
import { t } from '../i18n'
import { ProfileAssistant } from '../components/profile/ProfileAssistant'
import { ProfileHistorySection } from '../components/profile/ProfileHistory'
import { Avatar, SectionCard } from '../components/profile/fields'
import { normalizeDraft } from '../../shared/profile-schema'

function Tag({ children }: { children: string }) {
  return (
    <span className="rounded-full bg-brand/8 px-3 py-1 text-xs font-medium text-brand">{children}</span>
  )
}

export function MyProfile() {
  const { profile, loading, error, setProfile } = useProfile()
  const [assistantOpen, setAssistantOpen] = useState(false)

  if (loading) {
    return <p className="px-5 py-10 text-center text-sm text-muted">{t('common.loading')}</p>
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

  const metrics = [
    { label: t('profile.metrics_sprints'), value: profile.metrics.sprints ?? 0 },
    { label: t('profile.metrics_tasks'), value: profile.metrics.tasks_done ?? 0 },
    {
      label: t('profile.metrics_completion'),
      value: `${Math.round(profile.metrics.completion ?? 0)}%`,
    },
  ]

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
        <p className="text-sm leading-relaxed text-ink">
          {profile.bio || t('profile.no_bio')}
        </p>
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

      <SectionCard title={t('profile.metrics')}>
        <div className="grid grid-cols-3 gap-2 text-center">
          {metrics.map((metric) => (
            <div key={metric.label} className="rounded-2xl bg-brand/5 py-3">
              <p className="text-lg font-semibold text-ink">{metric.value}</p>
              <p className="mt-0.5 text-[11px] leading-tight text-muted">{metric.label}</p>
            </div>
          ))}
        </div>
      </SectionCard>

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
