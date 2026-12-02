import { useCallback, useEffect, useRef, useState } from 'react'
import { Heart, RotateCcw, SlidersHorizontal, Star, X } from 'lucide-react'
import { t } from '../i18n'
import { useProfile } from '../context/ProfileProvider'
import { SwipeCard, type CardSwipe } from '../components/discover/SwipeCard'
import { FiltersSheet } from '../components/discover/FiltersSheet'
import { MatchOverlay } from '../components/discover/MatchOverlay'
import { SafetySheet } from '../components/discover/SafetySheet'
import { Sheet } from '../components/ui/Sheet'
import { Button } from '../components/ui/Button'
import {
  activeFilterCount,
  blockUser,
  DECK_PAGE_SIZE,
  EMPTY_FILTERS,
  fetchDeck,
  normalizeFilters,
  reportUser,
  saveFilters,
  swipeProfile,
  undoProfile,
  type DiscoverFilters,
  type SwipeAction,
} from '../lib/discover'
import { notifyInviteDelivered } from '../lib/invitations'
import type { Profile } from '../lib/profile'

interface MatchState {
  matchId: string
  other: Profile
}

/**
 * Georgian message for a failed RPC. The deck used to fail silently (an empty
 * deck looked like "no more profiles"), so every RPC error now surfaces as a
 * visible toast.
 */
function rpcErrorMessage(err: unknown): string {
  const code = err instanceof Error ? err.message : ''
  if (code.includes('not_authenticated') || code.includes('JWT') || code.includes('jwt')) {
    return t('discover.error_session')
  }
  if (code.includes('invite_limit')) return t('discover.error_invite_limit')
  if (code.includes('blocked')) return t('discover.error_blocked')
  return t('discover.error')
}

export function Discover() {
  const { profile } = useProfile()

  const [filters, setFilters] = useState<DiscoverFilters>(EMPTY_FILTERS)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [deck, setDeck] = useState<Profile[]>([])
  const [index, setIndex] = useState(0)
  const [loading, setLoading] = useState(true)
  const [exhausted, setExhausted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [match, setMatch] = useState<MatchState | null>(null)
  const [noteOpen, setNoteOpen] = useState(false)
  const [note, setNote] = useState('')
  const [safetyOpen, setSafetyOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const initialised = useRef(false)
  const current = deck[index] ?? null

  const load = useCallback(async (next: DiscoverFilters) => {
    setLoading(true)
    setError(null)
    try {
      const page = await fetchDeck(next, 0, DECK_PAGE_SIZE)
      setDeck(page)
      setIndex(0)
      setExhausted(page.length < DECK_PAGE_SIZE)
    } catch (err) {
      setError(rpcErrorMessage(err))
      setToast(rpcErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  // First open: adopt the filters saved on the profile, then build the deck.
  useEffect(() => {
    if (!profile || initialised.current) return
    initialised.current = true
    const saved = normalizeFilters(profile.filters)
    setFilters(saved)
    void load(saved)
  }, [profile, load])

  // Paging: pull the next batch when the visible deck runs out.
  useEffect(() => {
    if (!profile || loading || exhausted || index < deck.length) return
    let cancelled = false
    setLoading(true)
    fetchDeck(filters, deck.length, DECK_PAGE_SIZE)
      .then((page) => {
        if (cancelled) return
        setDeck((prev) => [...prev, ...page])
        setExhausted(page.length < DECK_PAGE_SIZE)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(rpcErrorMessage(err))
        setToast(rpcErrorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [deck.length, exhausted, filters, index, loading, profile])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  async function handleSwipe(action: SwipeAction, noteText?: string) {
    if (!current || busy) return
    const target = current
    setBusy(true)
    setError(null)
    setIndex((value) => value + 1)
    try {
      const outcome = await swipeProfile(target.id, action, noteText)
      if (outcome.matched && outcome.matchId) {
        setMatch({ matchId: outcome.matchId, other: outcome.other ?? target })
      } else if (outcome.invited && outcome.inviteId) {
        // The like is a delivered invitation now: ask the server to email it.
        // The in-app notification already exists, so this never blocks the deck.
        void notifyInviteDelivered(outcome.inviteId)
      }
    } catch (err) {
      setIndex((value) => Math.max(0, value - 1))
      setError(rpcErrorMessage(err))
      setToast(rpcErrorMessage(err))
    } finally {
      setBusy(false)
      setNote('')
      setNoteOpen(false)
    }
  }

  async function handleUndo() {
    if (busy || index === 0) return
    const previous = deck[index - 1]
    if (!previous) return
    setBusy(true)
    try {
      await undoProfile(previous.id)
      setIndex((value) => Math.max(0, value - 1))
    } catch (err) {
      setError(rpcErrorMessage(err))
      setToast(rpcErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function applyFilters(next: DiscoverFilters) {
    setFiltersOpen(false)
    setFilters(next)
    if (profile) {
      // Saving the choice is a convenience; never block the deck on it.
      void saveFilters(profile.id, next).catch(() => undefined)
    }
    await load(next)
  }

  async function handleReport(reason: string) {
    if (!current) return
    try {
      await reportUser(current.id, reason)
      setToast(t('discover.reported'))
      setSafetyOpen(false)
      setIndex((value) => value + 1)
    } catch {
      setToast(t('discover.action_failed'))
    }
  }

  async function handleBlock() {
    if (!current) return
    try {
      await blockUser(current.id)
      setToast(t('discover.blocked'))
      setSafetyOpen(false)
      setIndex((value) => value + 1)
    } catch {
      setToast(t('discover.action_failed'))
    }
  }

  const filterCount = activeFilterCount(filters)

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 pb-2 pt-1">
        <button
          type="button"
          onClick={() => setFiltersOpen(true)}
          className="inline-flex items-center gap-2 rounded-full border border-brand/20 bg-surface px-3 py-2 text-sm font-semibold text-brand active:bg-surface/70"
        >
          <SlidersHorizontal aria-hidden className="size-4" />
          {t('discover.filters')}
          {filterCount > 0 ? (
            <span className="rounded-full bg-brand px-1.5 text-[11px] text-bg">{filterCount}</span>
          ) : null}
        </button>

        {current ? (
          <button
            type="button"
            onClick={() => setSafetyOpen(true)}
            className="rounded-full px-3 py-2 text-xs font-semibold text-ink/70 active:bg-ink/5"
          >
            {t('discover.menu')}
          </button>
        ) : null}
      </div>

      <div className="relative min-h-0 flex-1 px-4">
        {current ? (
          <>
            <div
              aria-hidden
              className="absolute inset-x-2 top-2 bottom-0 rounded-3xl bg-surface/60 shadow-card"
            />
            <SwipeCard
              key={current.id}
              profile={current}
              disabled={busy}
              onSwipe={(action: CardSwipe) => void handleSwipe(action)}
            />
          </>
        ) : loading ? (
          <div className="grid h-full place-items-center text-sm text-ink/70">{t('common.loading')}</div>
        ) : error ? (
          <div className="grid h-full place-items-center px-4 text-center">
            <div className="space-y-3">
              <h2 className="text-lg font-bold text-red-600">{t('discover.error_title')}</h2>
              <p className="text-sm text-ink/60">{error}</p>
              <div className="flex justify-center pt-1">
                <Button onClick={() => void load(filters)}>{t('discover.refresh')}</Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid h-full place-items-center px-4 text-center">
            <div className="space-y-3">
              <h2 className="text-lg font-bold text-brand">{t('discover.empty_title')}</h2>
              <p className="text-sm text-ink/60">{t('discover.empty_body')}</p>
              <div className="flex justify-center gap-2 pt-1">
                <Button variant="secondary" onClick={() => setFiltersOpen(true)}>
                  {t('discover.filters')}
                </Button>
                <Button onClick={() => void load(filters)}>{t('discover.refresh')}</Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {error && current ? (
        <p role="alert" className="px-4 pt-2 text-center text-sm text-red-600">
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-center gap-4 px-4 py-4">
        <button
          type="button"
          aria-label={t('discover.undo')}
          disabled={busy || index === 0}
          onClick={() => void handleUndo()}
          className="grid size-11 place-items-center rounded-full border border-ink/15 bg-surface text-ink/60 disabled:opacity-40"
        >
          <RotateCcw aria-hidden className="size-5" />
        </button>
        <button
          type="button"
          aria-label={t('discover.pass')}
          disabled={busy || !current}
          onClick={() => void handleSwipe('pass')}
          className="grid size-14 place-items-center rounded-full border border-accent/30 bg-surface text-accent disabled:opacity-40"
        >
          <X aria-hidden className="size-7" />
        </button>
        <button
          type="button"
          aria-label={t('discover.super')}
          disabled={busy || !current}
          onClick={() => setNoteOpen(true)}
          className="grid size-11 place-items-center rounded-full border border-brand/25 bg-surface text-brand disabled:opacity-40"
        >
          <Star aria-hidden className="size-5" />
        </button>
        <button
          type="button"
          aria-label={t('discover.like')}
          disabled={busy || !current}
          onClick={() => void handleSwipe('like')}
          className="grid size-14 place-items-center rounded-full bg-brand text-bg shadow-card disabled:opacity-40"
        >
          <Heart aria-hidden className="size-7" />
        </button>
      </div>

      {toast ? (
        <div
          role="alert"
          aria-live="assertive"
          className="pointer-events-none fixed inset-x-4 bottom-24 z-30 mx-auto w-fit max-w-full rounded-full bg-red-600 px-4 py-2 text-center text-xs font-semibold text-white shadow-card"
        >
          {toast}
        </div>
      ) : null}

      <FiltersSheet
        open={filtersOpen}
        filters={filters}
        onClose={() => setFiltersOpen(false)}
        onApply={(next) => void applyFilters(next)}
      />

      <Sheet
        open={noteOpen}
        title={t('discover.super_title')}
        onClose={() => setNoteOpen(false)}
        footer={
          <div className="mt-4">
            <Button
              onClick={() => void handleSwipe('super', note.trim() ? note.trim() : undefined)}
              disabled={busy}
            >
              {t('discover.super_send')}
            </Button>
          </div>
        }
      >
        <p className="mb-2 text-sm text-ink/70">{t('discover.super_hint')}</p>
        <textarea
          aria-label={t('discover.note_placeholder')}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={4}
          maxLength={400}
          placeholder={t('discover.note_placeholder')}
          className="w-full rounded-xl border border-ink/15 bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
        />
      </Sheet>

      {current ? (
        <SafetySheet
          open={safetyOpen}
          name={current.name}
          onClose={() => setSafetyOpen(false)}
          onReport={handleReport}
          onBlock={handleBlock}
        />
      ) : null}

      {match ? (
        <MatchOverlay
          me={profile}
          other={match.other}
          matchId={match.matchId}
          onClose={() => setMatch(null)}
        />
      ) : null}
    </div>
  )
}
