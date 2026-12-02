import { useEffect, useState } from 'react'
import { t } from '../../i18n'
import { supabase } from '../../lib/supabase'
import { fetchProfileHistory, type ProfileHistory } from '../../lib/reviews'
import { SectionCard } from './fields'

/**
 * Collaboration history + metrics (SPEC §8/§10).
 * Visibility is decided by the `profile_history` RPC, not here: detailed
 * metrics and traits only appear when the owner opted in (`show_traits`) and
 * there are at least two completed sprints.
 */
export function ProfileHistorySection({ userId, isSelf }: { userId: string; isSelf: boolean }) {
  const [data, setData] = useState<ProfileHistory | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true

    async function run() {
      try {
        // Agent 4 runs for the signed-in user's own profile only.
        if (isSelf) {
          const { data: session } = (await supabase?.auth.getSession()) ?? { data: { session: null } }
          const token = session.session?.access_token
          if (token) {
            await fetch('/api/agents/profile-analyst', {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}` },
            }).catch(() => undefined)
          }
        }
        const history = await fetchProfileHistory(userId)
        if (alive) setData(history)
      } catch {
        if (alive) setFailed(true)
      } finally {
        if (alive) setLoading(false)
      }
    }

    void run()
    return () => {
      alive = false
    }
  }, [userId, isSelf])

  if (loading) {
    return (
      <SectionCard title={t('history.title')}>
        <p className="text-xs text-muted">{t('common.loading')}</p>
      </SectionCard>
    )
  }

  if (failed || !data) {
    return (
      <SectionCard title={t('history.title')}>
        <p className="text-xs text-muted">{t('history.unavailable')}</p>
      </SectionCard>
    )
  }

  const metrics = data.metrics
  const traits = metrics.traits ?? []
  const rows: Array<[string, string]> = [
    [t('history.sprints'), String(metrics.sprints ?? 0)],
    [t('history.tasks_done'), String(metrics.tasks_done ?? 0)],
    [t('history.reviews'), String(metrics.reviews_received ?? 0)],
  ]

  if (data.show_traits) {
    rows.push(
      [t('profile.metrics_completion'), `${Math.round(metrics.completion ?? 0)}%`],
      [t('history.on_time'), metrics.on_time === null || metrics.on_time === undefined ? '—' : `${Math.round(metrics.on_time)}%`],
      [
        t('history.stress'),
        metrics.on_time_after_stress === null || metrics.on_time_after_stress === undefined
          ? '—'
          : `${Math.round(metrics.on_time_after_stress)}%`,
      ],
    )
  }

  return (
    <SectionCard title={t('history.title')}>
      <dl className="grid grid-cols-3 gap-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse rounded-xl bg-bg px-2 py-3 text-center">
            <dt className="mt-1 text-[11px] leading-tight text-ink/70">{label}</dt>
            <dd className="text-2xl font-bold leading-none text-brand">{value}</dd>
          </div>
        ))}
      </dl>

      {!data.show_traits && (
        <p className="mt-2 text-[11px] text-muted">
          {isSelf ? t('history.metrics_locked') : t('history.traits_hidden')}
        </p>
      )}

      {data.show_traits && traits.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {traits.map((trait) => (
            <span
              key={trait.key}
              className="rounded-full border border-line bg-bg px-2.5 py-1 text-[11px] font-semibold text-ink"
            >
              {trait.label}: {trait.value === null ? '—' : `${Math.round(trait.value)}%`}
              {trait.level ? ` · ${trait.level}` : ''}
            </span>
          ))}
        </div>
      )}

      {data.ai_summary ? (
        <p className="mt-3 rounded-xl border border-brand/20 bg-brand/5 p-3 text-xs text-ink">
          <span className="font-semibold text-brand">{t('history.summary')}: </span>
          {data.ai_summary}
        </p>
      ) : (
        data.show_traits && (
          <p className="mt-3 text-[11px] text-muted">{t('history.summary_empty')}</p>
        )
      )}

      <div className="mt-4 space-y-2">
        {data.history.length === 0 ? (
          <p className="text-xs text-muted">{t('history.empty')}</p>
        ) : (
          data.history.map((entry) => (
            <div key={entry.sprint_id} className="rounded-xl border border-line bg-bg p-3">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-ink">{entry.name}</p>
                <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[10px] font-semibold text-muted">
                  {entry.outcome === 'partnership'
                    ? t('history.partnership')
                    : entry.outcome === 'ended'
                      ? t('history.ended')
                      : t('history.active')}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-muted">
                {entry.partner_name
                  ? t('history.with', { name: entry.partner_name })
                  : t('history.solo')}
                {entry.end_date ? ` · ${entry.end_date}` : ''}
              </p>
              <p className="mt-1 text-[11px] font-semibold text-ink">
                {t('history.tasks', { done: entry.tasks_done, total: entry.tasks_total })}
              </p>
            </div>
          ))
        )}
      </div>
    </SectionCard>
  )
}
