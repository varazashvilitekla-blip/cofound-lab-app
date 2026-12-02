import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { t } from '../i18n'
import {
  fetchReviewState,
  replyToReview,
  ReviewError,
  submitDecision,
  submitReview,
  type ReceivedReview,
  type ReviewAnswers,
  type ReviewState,
  type ReviewTeammate,
} from '../lib/reviews'
import { ScreenSkeleton } from '../components/ui/Skeleton'

const RATINGS = [1, 2, 3, 4, 5]

function errorText(error: unknown): string {
  if (error instanceof ReviewError) {
    switch (error.code) {
      case 'review_exists':
        return t('review.err_exists')
      case 'review_not_open':
        return t('review.err_not_open')
      case 'reviews_locked':
        return t('review.err_locked')
      case 'comment_exists':
        return t('review.err_comment_exists')
      case 'decision_closed':
        return t('review.err_closed')
      case 'not_a_member':
        return t('review.err_member')
      default:
        break
    }
  }
  return t('review.save_failed')
}

function Rating({
  label,
  value,
  onChange,
  noneLabel,
}: {
  label: string
  value: number | null
  onChange: (next: number | null) => void
  noneLabel?: string
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-ink">{label}</p>
      <div className="flex gap-1.5">
        {RATINGS.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            className={`h-9 w-9 rounded-xl border text-sm font-semibold transition ${
              value === n ? 'border-brand bg-brand text-bg' : 'border-line bg-surface text-ink'
            }`}
          >
            {n}
          </button>
        ))}
      </div>
      {noneLabel && (
        <button
          type="button"
          onClick={() => onChange(null)}
          className={`text-xs ${value === null ? 'font-semibold text-brand' : 'text-muted'}`}
        >
          {noneLabel}
        </button>
      )}
    </div>
  )
}

function ReviewForm({
  sprintId,
  teammate,
  onSaved,
}: {
  sprintId: string
  teammate: ReviewTeammate
  onSaved: () => void
}) {
  const [answers, setAnswers] = useState<ReviewAnswers>({
    q1: 0,
    q2: 0,
    q3: 0,
    q4: null,
    q5: 0,
    q6: 0,
    q7: true,
    q8: '',
  })
  const [q7Chosen, setQ7Chosen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const complete =
    answers.q1 > 0 && answers.q2 > 0 && answers.q3 > 0 && answers.q5 > 0 && answers.q6 > 0 && q7Chosen

  async function send() {
    setBusy(true)
    setError('')
    try {
      await submitReview(sprintId, teammate.id, answers)
      onSaved()
    } catch (err) {
      setError(errorText(err))
      setConfirming(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-surface p-4">
      <header className="flex items-center gap-3">
        {teammate.photo_url ? (
          <img src={teammate.photo_url} alt="" className="h-9 w-9 rounded-full object-cover" />
        ) : (
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand/15 text-sm font-bold text-brand">
            {teammate.name.slice(0, 1)}
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{teammate.name}</p>
          {teammate.role && <p className="truncate text-xs text-muted">{teammate.role}</p>}
        </div>
      </header>

      <div className="mt-4 space-y-4">
        <Rating label={t('review.q1')} value={answers.q1 || null} onChange={(v) => setAnswers({ ...answers, q1: v ?? 0 })} />
        <Rating label={t('review.q2')} value={answers.q2 || null} onChange={(v) => setAnswers({ ...answers, q2: v ?? 0 })} />
        <Rating label={t('review.q3')} value={answers.q3 || null} onChange={(v) => setAnswers({ ...answers, q3: v ?? 0 })} />
        <Rating
          label={t('review.q4')}
          value={answers.q4}
          onChange={(v) => setAnswers({ ...answers, q4: v })}
          noneLabel={t('review.q4_none')}
        />
        <Rating label={t('review.q5')} value={answers.q5 || null} onChange={(v) => setAnswers({ ...answers, q5: v ?? 0 })} />
        <Rating label={t('review.q6')} value={answers.q6 || null} onChange={(v) => setAnswers({ ...answers, q6: v ?? 0 })} />

        <div className="space-y-1.5">
          <p className="text-sm font-medium text-ink">{t('review.q7')}</p>
          <div className="flex gap-2">
            {[true, false].map((option) => (
              <button
                key={String(option)}
                type="button"
                onClick={() => {
                  setAnswers({ ...answers, q7: option })
                  setQ7Chosen(true)
                }}
                className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${
                  q7Chosen && answers.q7 === option
                    ? 'border-brand bg-brand text-bg'
                    : 'border-line bg-surface text-ink'
                }`}
              >
                {option ? t('review.yes') : t('review.no')}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-sm font-medium text-ink" htmlFor={`q8-${teammate.id}`}>
            {t('review.q8')}
          </label>
          <textarea
            id={`q8-${teammate.id}`}
            value={answers.q8}
            maxLength={500}
            rows={3}
            onChange={(event) => setAnswers({ ...answers, q8: event.target.value })}
            placeholder={t('review.q8_placeholder')}
            className="w-full resize-none rounded-xl border border-line bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-brand"
          />
        </div>
      </div>

      {error && <p className="mt-3 text-xs font-medium text-red-500">{error}</p>}

      {confirming ? (
        <div className="mt-4 rounded-xl border border-brand/40 bg-brand/5 p-3">
          <p className="text-sm font-semibold text-ink">{t('review.confirm_title')}</p>
          <p className="mt-1 text-xs text-muted">{t('review.confirm_body')}</p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void send()}
              className="flex-1 rounded-full bg-brand py-2 text-sm font-bold text-bg disabled:opacity-50"
            >
              {busy ? t('common.saving') : t('review.confirm_yes')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirming(false)}
              className="flex-1 rounded-full border border-line py-2 text-sm font-semibold text-ink"
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={!complete}
          onClick={() => setConfirming(true)}
          className="mt-4 w-full rounded-full bg-brand py-2.5 text-sm font-bold text-bg disabled:opacity-40"
        >
          {t('review.submit')}
        </button>
      )}
    </section>
  )
}

function ReceivedCard({ review }: { review: ReceivedReview }) {
  const [reply, setReply] = useState('')
  const [comment, setComment] = useState(review.comment)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function sendReply() {
    if (!reply.trim()) return
    setBusy(true)
    setError('')
    try {
      await replyToReview(review.id, reply.trim())
      setComment({ id: 'local', body: reply.trim() })
      setReply('')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const rows: Array<[string, string]> = [
    [t('review.q1'), review.q1 ? `${review.q1}/5` : '—'],
    [t('review.q2'), review.q2 ? `${review.q2}/5` : '—'],
    [t('review.q3'), review.q3 ? `${review.q3}/5` : '—'],
    [t('review.q4'), review.q4 ? `${review.q4}/5` : t('review.q4_none')],
    [t('review.q5'), review.q5 ? `${review.q5}/5` : '—'],
    [t('review.q6'), review.q6 ? `${review.q6}/5` : '—'],
    [t('review.q7'), review.q7 ? t('review.yes') : t('review.no')],
  ]

  return (
    <section className="rounded-2xl border border-line bg-surface p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t('review.anonymous')}</p>
      <dl className="mt-2 space-y-1.5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-start justify-between gap-3">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="text-xs font-semibold text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {review.q8 && <p className="mt-3 rounded-xl bg-bg p-3 text-sm text-ink">{review.q8}</p>}

      {comment ? (
        <div className="mt-3 rounded-xl border border-line p-3">
          <p className="text-xs font-semibold text-brand">{t('review.reply')}</p>
          <p className="mt-1 text-sm text-ink">{comment.body}</p>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          <textarea
            value={reply}
            maxLength={1000}
            rows={2}
            onChange={(event) => setReply(event.target.value)}
            placeholder={t('review.reply_placeholder')}
            className="w-full resize-none rounded-xl border border-line bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-brand"
          />
          {error && <p className="text-xs font-medium text-red-500">{error}</p>}
          <button
            type="button"
            disabled={busy || !reply.trim()}
            onClick={() => void sendReply()}
            className="w-full rounded-full border border-brand py-2 text-sm font-semibold text-brand disabled:opacity-40"
          >
            {busy ? t('common.saving') : t('review.reply_send')}
          </button>
        </div>
      )}
    </section>
  )
}

export function Review() {
  const { roomId = '' } = useParams<{ roomId: string }>()
  const [state, setState] = useState<ReviewState | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [deciding, setDeciding] = useState(false)

  const load = useCallback(async () => {
    try {
      const next = await fetchReviewState(roomId)
      setState(next)
      setError('')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setLoading(false)
    }
  }, [roomId])

  useEffect(() => {
    void load()
  }, [load])

  async function decide(value: boolean) {
    setDeciding(true)
    try {
      await submitDecision(roomId, value)
      await load()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setDeciding(false)
    }
  }

  if (loading) {
    return <ScreenSkeleton rows={4} />
  }

  if (!state) {
    return (
      <div className="px-4 pt-8">
        <p className="text-sm text-muted">{error || t('review.load_failed')}</p>
        <Link to="/projects" className="mt-4 inline-block text-sm font-semibold text-brand">
          {t('review.back')}
        </Link>
      </div>
    )
  }

  const pending = state.teammates.filter((mate) => !mate.submitted)
  const decision = state.decision

  return (
    <div className="space-y-4 px-4 pb-28 pt-4">
      <header className="space-y-1">
        <Link to={`/room/${state.sprint_id}`} className="text-xs font-semibold text-brand">
          ← {t('review.back')}
        </Link>
        <h1 className="text-xl font-bold text-ink">{t('review.title')}</h1>
        <p className="text-sm text-muted">{state.sprint_name}</p>
      </header>

      {error && <p className="text-xs font-medium text-red-500">{error}</p>}

      {!state.phase_open && (
        <section className="rounded-2xl border border-line bg-surface p-4">
          <p className="text-sm font-semibold text-ink">{t('review.phase_locked')}</p>
          <p className="mt-1 text-xs text-muted">{t('review.phase_locked_hint')}</p>
        </section>
      )}

      {state.phase_open && !state.unlocked && (
        <section className="rounded-2xl border border-brand/30 bg-brand/5 p-4">
          <p className="text-sm font-semibold text-ink">{t('review.blind_locked')}</p>
          <p className="mt-1 text-xs text-muted">
            {t('review.blind_progress', { done: state.submitted_count, total: state.total })}
          </p>
        </section>
      )}

      {state.phase_open &&
        pending.map((mate) => (
          <ReviewForm key={mate.id} sprintId={state.sprint_id} teammate={mate} onSaved={() => void load()} />
        ))}

      {state.phase_open && state.my_submitted && (
        <p className="rounded-xl bg-brand/10 px-3 py-2 text-xs font-semibold text-brand">
          {t('review.sent')}
        </p>
      )}

      {state.unlocked && (
        <section className="space-y-2">
          <h2 className="text-sm font-bold text-ink">{t('review.received')}</h2>
          {state.received.length === 0 ? (
            <p className="text-xs text-muted">{t('review.received_empty')}</p>
          ) : (
            state.received.map((review) => <ReceivedCard key={review.id} review={review} />)
          )}
        </section>
      )}

      {state.unlocked && (
        <section className="rounded-2xl border border-line bg-surface p-4">
          <h2 className="text-sm font-bold text-ink">{t('review.decision_title')}</h2>
          <p className="mt-1 text-xs text-muted">{t('review.decision_hint')}</p>

          {decision.both ? (
            <div className="mt-3 space-y-3">
              <p className={`text-sm font-semibold ${decision.all_yes ? 'text-brand' : 'text-ink'}`}>
                {decision.all_yes ? t('review.decision_partnership') : t('review.decision_new_match')}
              </p>
              {!decision.all_yes && (
                <Link
                  to="/discover"
                  className="block rounded-full bg-brand py-2.5 text-center text-sm font-bold text-bg"
                >
                  {t('review.decision_new_match_cta')}
                </Link>
              )}
            </div>
          ) : decision.mine === null ? (
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={deciding}
                onClick={() => void decide(true)}
                className="flex-1 rounded-full bg-brand py-2.5 text-sm font-bold text-bg disabled:opacity-50"
              >
                {t('review.decision_continue')}
              </button>
              <button
                type="button"
                disabled={deciding}
                onClick={() => void decide(false)}
                className="flex-1 rounded-full border border-line py-2.5 text-sm font-semibold text-ink disabled:opacity-50"
              >
                {t('review.decision_stop')}
              </button>
            </div>
          ) : (
            <p className="mt-3 rounded-xl bg-bg px-3 py-2 text-xs text-muted">
              {t('review.decision_wait', { done: decision.decided, total: decision.total })}
            </p>
          )}
        </section>
      )}
    </div>
  )
}
