import { useState } from 'react'
import type { ReactNode } from 'react'
import { GOALS, HOURS, ROLES } from '../../../shared/profile-schema'
import { t } from '../../i18n'
import { Button } from '../ui/Button'
import { Sheet } from '../ui/Sheet'
import { EMPTY_FILTERS, type DiscoverFilters } from '../../lib/discover'

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={[
        'rounded-full border px-3 py-1.5 text-sm transition-colors',
        active
          ? 'border-brand bg-brand text-bg'
          : 'border-ink/15 bg-surface text-ink active:bg-surface/70',
      ].join(' ')}
    >
      {children}
    </button>
  )
}

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value]
}

/** Filter sheet for the discover deck; state is local until "apply". */
export function FiltersSheet({
  open,
  filters,
  onClose,
  onApply,
}: {
  open: boolean
  filters: DiscoverFilters
  onClose: () => void
  onApply: (next: DiscoverFilters) => void
}) {
  const [draft, setDraft] = useState<DiscoverFilters>(filters)
  const [skills, setSkills] = useState(filters.skills.join(', '))

  // Re-sync when the sheet is reopened with different saved filters.
  const [syncedFor, setSyncedFor] = useState(filters)
  if (open && syncedFor !== filters) {
    setSyncedFor(filters)
    setDraft(filters)
    setSkills(filters.skills.join(', '))
  }

  function apply() {
    const parsedSkills = skills
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 8)
    onApply({ ...draft, skills: parsedSkills })
  }

  return (
    <Sheet
      open={open}
      title={t('discover.filters_title')}
      onClose={onClose}
      footer={
        <div className="mt-5 flex gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setDraft(EMPTY_FILTERS)
              setSkills('')
            }}
          >
            {t('discover.reset')}
          </Button>
          <Button onClick={apply}>{t('discover.apply')}</Button>
        </div>
      }
    >
      <div className="space-y-4">
        <section>
          <h3 className="mb-2 text-sm font-semibold text-ink/70">{t('discover.filter_roles')}</h3>
          <div className="flex flex-wrap gap-2">
            {ROLES.map((role) => (
              <Chip
                key={role}
                active={draft.roles.includes(role)}
                onClick={() => setDraft({ ...draft, roles: toggle(draft.roles, role) })}
              >
                {role}
              </Chip>
            ))}
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold text-ink/70">{t('discover.filter_goal')}</h3>
          <div className="flex flex-wrap gap-2">
            {GOALS.map((goal) => (
              <Chip
                key={goal}
                active={draft.goal === goal}
                onClick={() => setDraft({ ...draft, goal: draft.goal === goal ? '' : goal })}
              >
                {goal}
              </Chip>
            ))}
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold text-ink/70">{t('discover.filter_hours')}</h3>
          <div className="flex flex-wrap gap-2">
            {HOURS.map((hours) => (
              <Chip
                key={hours}
                active={draft.hours.includes(hours)}
                onClick={() => setDraft({ ...draft, hours: toggle(draft.hours, hours) })}
              >
                {hours}
              </Chip>
            ))}
          </div>
        </section>

        <section>
          <label
            htmlFor="filter-skills"
            className="mb-2 block text-sm font-semibold text-ink/70"
          >
            {t('discover.filter_skills')}
          </label>
          <input
            id="filter-skills"
            value={skills}
            onChange={(event) => setSkills(event.target.value)}
            placeholder={t('discover.filter_skills_placeholder')}
            className="w-full rounded-xl border border-ink/15 bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:border-brand"
          />
        </section>

        <section>
          <label htmlFor="filter-city" className="mb-2 block text-sm font-semibold text-ink/70">
            {t('discover.filter_city')}
          </label>
          <input
            id="filter-city"
            value={draft.city}
            disabled={draft.remote}
            onChange={(event) => setDraft({ ...draft, city: event.target.value })}
            placeholder={t('discover.filter_city_placeholder')}
            className="w-full rounded-xl border border-ink/15 bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:border-brand disabled:opacity-50"
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <Chip
              active={draft.remote}
              onClick={() => setDraft({ ...draft, remote: !draft.remote })}
            >
              {t('discover.filter_remote')}
            </Chip>
          </div>
        </section>
      </div>
    </Sheet>
  )
}
