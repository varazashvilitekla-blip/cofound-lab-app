import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { ArrowLeft, Camera, Sparkles } from 'lucide-react'
import { useAuth } from '../context/AuthProvider'
import { useProfile } from '../context/ProfileProvider'
import { saveProfile, uploadAvatar } from '../lib/profile'
import {
  GOALS,
  HOURS,
  LANGUAGE_OPTIONS,
  MAX_BIO,
  MAX_SKILLS,
  MIN_SKILLS,
  REMOTE_CITY,
  ROLES,
  emptyDraft,
  normalizeDraft,
  validateDraft,
  type ProfileDraft,
} from '../../shared/profile-schema'
import { t } from '../i18n'
import { ProfileAssistant } from '../components/profile/ProfileAssistant'
import {
  Avatar,
  Chip,
  ChipSelect,
  CustomChipInput,
  Field,
  TextArea,
  TextInput,
  errorText,
} from '../components/profile/fields'
import { ScreenSkeleton } from '../components/ui/Skeleton'

export function ProfileEdit() {
  const { user } = useAuth()
  const { profile, loading, setProfile } = useProfile()
  const navigate = useNavigate()

  const [draft, setDraft] = useState<ProfileDraft>(() => normalizeDraft(profile))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showErrors, setShowErrors] = useState(false)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const photoInput = useRef<HTMLInputElement>(null)
  const seeded = useRef(false)

  useEffect(() => {
    if (seeded.current || !profile) return
    seeded.current = true
    setDraft(normalizeDraft(profile))
  }, [profile])

  const set = <K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }))

  const validation = validateDraft(draft)
  const errors = showErrors ? validation.errors : {}

  const onPhoto = async (file: File | undefined) => {
    if (!file || !user) return
    setPhotoBusy(true)
    setError(null)
    try {
      const url = await uploadAvatar(user.id, file)
      set('photo_url', url)
    } catch (cause) {
      const code = (cause as Error).message
      setError(
        code === 'avatar_too_large'
          ? t('profile.photo_too_large')
          : code === 'avatar_type'
            ? t('profile.photo_type')
            : t('errors.save_failed'),
      )
    } finally {
      setPhotoBusy(false)
      if (photoInput.current) photoInput.current.value = ''
    }
  }

  const submit = async () => {
    if (!user) return
    if (!validation.ok) {
      setShowErrors(true)
      setError(t('onboarding.fix_fields'))
      return
    }
    setSaving(true)
    setError(null)
    try {
      const saved = await saveProfile(user.id, draft, user.email ?? '')
      setProfile(saved)
      navigate('/profile', { replace: true })
    } catch (cause) {
      console.error(cause)
      setError(t('errors.save_failed'))
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <ScreenSkeleton rows={5} />
  }

  const skills = [...new Set([...draft.skills, ...emptyDraft().skills])]

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between px-5 pt-5">
        <button
          type="button"
          onClick={() => navigate('/profile')}
          aria-label={t('common.back')}
          className="grid size-9 place-items-center rounded-full text-ink active:bg-brand/5"
        >
          <ArrowLeft className="size-5" aria-hidden="true" />
        </button>
        <h1 className="text-base font-semibold text-ink">{t('profile.edit_title')}</h1>
        <button
          type="button"
          onClick={() => setAssistantOpen(true)}
          aria-label={t('profile.improve')}
          className="grid size-9 place-items-center rounded-full text-brand active:bg-brand/5"
        >
          <Sparkles className="size-5" aria-hidden="true" />
        </button>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
        <div className="flex items-center gap-4">
          <Avatar name={draft.name || t('profile.you')} photoUrl={draft.photo_url} size={72} />
          <button
            type="button"
            onClick={() => photoInput.current?.click()}
            disabled={photoBusy}
            className="inline-flex items-center gap-2 rounded-full border border-brand/20 px-3.5 py-2 text-sm font-medium text-brand disabled:opacity-50"
          >
            <Camera className="size-4" aria-hidden="true" />
            {photoBusy ? t('common.loading') : t('profile.upload_photo')}
          </button>
          <input
            ref={photoInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(event) => void onPhoto(event.target.files?.[0])}
          />
        </div>

        <Field label={t('profile.name')} error={errorText(errors.name)}>
          <TextInput
            value={draft.name}
            onChange={(value) => set('name', value)}
            placeholder={t('profile.name_placeholder')}
            maxLength={120}
            autoComplete="name"
          />
        </Field>

        <Field label={t('profile.role')} error={errorText(errors.role)}>
          <ChipSelect
            options={ROLES}
            value={draft.role ? [draft.role] : []}
            onChange={(next) => set('role', next[0] ?? '')}
          />
        </Field>

        <Field
          label={t('profile.skills')}
          hint={t('profile.skills_hint', { min: MIN_SKILLS, max: MAX_SKILLS })}
          error={errorText(errors.skills)}
        >
          <div className="flex flex-wrap gap-2">
            {skills.map((skill) => (
              <Chip
                key={skill}
                label={skill}
                selected={draft.skills.includes(skill)}
                onClick={() =>
                  set(
                    'skills',
                    draft.skills.includes(skill)
                      ? draft.skills.filter((item) => item !== skill)
                      : draft.skills.length >= MAX_SKILLS
                        ? draft.skills
                        : [...draft.skills, skill],
                  )
                }
              />
            ))}
          </div>
          <CustomChipInput
            placeholder={t('profile.add_custom')}
            disabled={draft.skills.length >= MAX_SKILLS}
            onAdd={(value) =>
              set('skills', draft.skills.length >= MAX_SKILLS ? draft.skills : [...draft.skills, value])
            }
          />
        </Field>

        <Field
          label={t('profile.looking_for')}
          hint={t('profile.looking_for_hint')}
          error={errorText(errors.looking_for)}
        >
          <ChipSelect
            options={ROLES}
            value={draft.looking_for}
            onChange={(next) => set('looking_for', next)}
            multiple
          />
        </Field>

        <Field label={t('profile.goal')} error={errorText(errors.goal)}>
          <ChipSelect
            options={GOALS}
            value={draft.goal ? [draft.goal] : []}
            onChange={(next) => set('goal', next[0] ?? '')}
          />
        </Field>

        <Field label={t('profile.hours')} hint={t('profile.hours_hint')} error={errorText(errors.hours)}>
          <ChipSelect
            options={HOURS}
            value={draft.hours ? [draft.hours] : []}
            onChange={(next) => set('hours', next[0] ?? '')}
          />
        </Field>

        <Field label={t('profile.city')} error={errorText(errors.city)}>
          <TextInput
            value={draft.city}
            onChange={(value) => set('city', value)}
            placeholder={t('profile.city_placeholder')}
            maxLength={80}
          />
          <div className="mt-2">
            <Chip
              label={REMOTE_CITY}
              selected={draft.city === REMOTE_CITY}
              onClick={() => set('city', draft.city === REMOTE_CITY ? '' : REMOTE_CITY)}
            />
          </div>
        </Field>

        <Field
          label={t('profile.languages')}
          hint={t('profile.languages_hint')}
          error={errorText(errors.languages)}
        >
          <ChipSelect
            options={LANGUAGE_OPTIONS}
            value={draft.languages}
            onChange={(next) => set('languages', next)}
            multiple
          />
        </Field>

        <Field
          label={t('profile.bio')}
          hint={t('profile.bio_hint', { count: draft.bio.length, max: MAX_BIO })}
          error={errorText(errors.bio)}
        >
          <TextArea
            value={draft.bio}
            onChange={(value) => set('bio', value.slice(0, MAX_BIO))}
            placeholder={t('profile.bio_placeholder')}
            rows={4}
            maxLength={MAX_BIO}
          />
        </Field>

        <Field label={t('profile.interests')} hint={t('profile.interests_hint')}>
          <ChipSelect
            options={[...new Set([...draft.interests, ...DEFAULT_INTERESTS])]}
            value={draft.interests}
            onChange={(next) => set('interests', next)}
            multiple
            max={10}
          />
          <CustomChipInput
            placeholder={t('profile.add_custom')}
            onAdd={(value) =>
              set(
                'interests',
                draft.interests.length >= 10 ? draft.interests : [...draft.interests, value],
              )
            }
          />
        </Field>

        <Field label={t('profile.linkedin')}>
          <TextInput
            value={draft.linkedin}
            onChange={(value) => set('linkedin', value)}
            placeholder="https://linkedin.com/in/..."
            inputMode="url"
            maxLength={300}
          />
        </Field>

        <Field label={t('profile.portfolio')}>
          <TextInput
            value={draft.portfolio}
            onChange={(value) => set('portfolio', value)}
            placeholder="https://..."
            inputMode="url"
            maxLength={300}
          />
        </Field>

        {error ? (
          <p role="alert" className="rounded-2xl bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </p>
        ) : null}
      </div>

      <div className="border-t border-brand/10 px-5 py-4">
        <button
          type="button"
          onClick={() => void submit()}
          disabled={saving}
          className="w-full rounded-full bg-brand py-3.5 text-sm font-semibold text-white shadow-sm disabled:opacity-60"
        >
          {saving ? t('common.saving') : t('common.save')}
        </button>
      </div>

      <ProfileAssistant
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        draft={draft}
        onApply={(next) => setDraft(next)}
        onSaved={(saved) => {
          setProfile(saved)
          setAssistantOpen(false)
          navigate('/profile', { replace: true })
        }}
      />
    </div>
  )
}

const DEFAULT_INTERESTS = ['AI', 'EdTech', 'FinTech', 'მდგრადობა', 'გეიმინგი', 'HealthTech', 'მარკეტფლეისი']
