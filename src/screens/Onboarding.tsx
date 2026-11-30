import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { ArrowLeft, Camera, Sparkles } from 'lucide-react'
import { useAuth } from '../context/AuthProvider'
import { useProfile } from '../context/ProfileProvider'
import { saveProfile, uploadAvatar } from '../lib/profile'
import {
  DEFAULT_LANGUAGES,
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
  Progress,
  TextArea,
  TextInput,
  errorText,
} from '../components/profile/fields'

const SKILL_SUGGESTIONS = [
  'Growth',
  'SEO',
  'კონტენტი',
  'ბრენდინგი',
  'Figma',
  'UI/UX',
  'React',
  'TypeScript',
  'Node.js',
  'Python',
  'მობილური აპი',
  'პროდუქტის მენეჯმენტი',
  'მონაცემები',
  'გაყიდვები',
]
const INTEREST_SUGGESTIONS = ['AI', 'EdTech', 'FinTech', 'მდგრადობა', 'გეიმინგი', 'HealthTech', 'მარკეტფლეისი']

const STEPS = ['onboarding.step_basics', 'onboarding.step_role', 'onboarding.step_goal'] as const

export function Onboarding() {
  const { user } = useAuth()
  const { profile, setProfile } = useProfile()
  const navigate = useNavigate()

  const [draft, setDraft] = useState<ProfileDraft>(() =>
    emptyDraft({
      name: (user?.user_metadata?.full_name as string | undefined) ?? '',
      email: user?.email ?? '',
      photo_url: (user?.user_metadata?.avatar_url as string | undefined) ?? null,
    }),
  )
  const [step, setStep] = useState(0)
  const [showErrors, setShowErrors] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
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

  const stepFields: Array<Array<keyof ProfileDraft>> = [
    ['name', 'city', 'hours', 'languages'],
    ['role', 'skills', 'looking_for'],
    ['goal', 'bio', 'linkedin', 'portfolio'],
  ]

  const stepValid = stepFields[step].every((field) => !validation.errors[field])

  const next = () => {
    if (!stepValid) {
      setShowErrors(true)
      return
    }
    setShowErrors(false)
    setStep((prev) => Math.min(prev + 1, STEPS.length - 1))
  }

  const onPhoto = async (file: File | undefined) => {
    if (!file || !user) return
    setPhotoBusy(true)
    setSaveError(null)
    try {
      const url = await uploadAvatar(user.id, file)
      set('photo_url', url)
    } catch (cause) {
      const code = (cause as Error).message
      setSaveError(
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

  const finish = async () => {
    if (!user) return
    if (!validation.ok) {
      setShowErrors(true)
      const firstInvalid = stepFields.findIndex((fields) =>
        fields.some((field) => validation.errors[field]),
      )
      if (firstInvalid >= 0) setStep(firstInvalid)
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      const saved = await saveProfile(user.id, draft, user.email ?? '')
      setProfile(saved)
      navigate('/discover', { replace: true })
    } catch (cause) {
      setSaveError(t('errors.save_failed'))
      console.error(cause)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex h-full flex-col">
      <header className="px-5 pt-6">
        <div className="flex items-center justify-between">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep((prev) => Math.max(0, prev - 1))}
              aria-label={t('common.back')}
              className="grid size-9 place-items-center rounded-full text-ink active:bg-brand/5"
            >
              <ArrowLeft className="size-5" aria-hidden="true" />
            </button>
          ) : (
            <span className="size-9" />
          )}
          <span className="text-xs font-medium text-muted">
            {t('onboarding.progress', { current: step + 1, total: STEPS.length })}
          </span>
          <span className="size-9" />
        </div>
        <div className="mt-3">
          <Progress value={((step + 1) / STEPS.length) * 100} />
        </div>
        <h1 className="mt-4 text-xl font-semibold text-ink">{t(STEPS[step])}</h1>
        <p className="mt-1 text-sm text-muted">{t('onboarding.subtitle')}</p>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
        <button
          type="button"
          onClick={() => setAssistantOpen(true)}
          className="flex w-full items-center gap-3 rounded-3xl border border-brand/20 bg-gradient-to-r from-brand/5 to-accent/5 px-4 py-3 text-left"
        >
          <Sparkles className="size-5 shrink-0 text-brand" aria-hidden="true" />
          <span className="flex-1">
            <span className="block text-sm font-semibold text-ink">{t('onboarding.cv_title')}</span>
            <span className="block text-xs text-muted">{t('onboarding.cv_hint')}</span>
          </span>
        </button>

        {step === 0 ? (
          <>
            <div className="flex items-center gap-4">
              <Avatar name={draft.name || t('profile.you')} photoUrl={draft.photo_url} size={72} />
              <div className="flex-1">
                <button
                  type="button"
                  onClick={() => photoInput.current?.click()}
                  disabled={photoBusy}
                  className="inline-flex items-center gap-2 rounded-full border border-brand/20 px-3.5 py-2 text-sm font-medium text-brand disabled:opacity-50"
                >
                  <Camera className="size-4" aria-hidden="true" />
                  {photoBusy ? t('common.loading') : t('profile.upload_photo')}
                </button>
                <p className="mt-1 text-xs text-muted">{t('profile.photo_hint')}</p>
                <input
                  ref={photoInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(event) => void onPhoto(event.target.files?.[0])}
                />
              </div>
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

            <Field label={t('profile.hours')} hint={t('profile.hours_hint')} error={errorText(errors.hours)}>
              <ChipSelect
                options={HOURS}
                value={draft.hours ? [draft.hours] : []}
                onChange={(next) => set('hours', next[0] ?? '')}
              />
            </Field>

            <Field
              label={t('profile.languages')}
              hint={t('profile.languages_hint')}
              error={errorText(errors.languages)}
            >
              <ChipSelect
                options={LANGUAGE_OPTIONS}
                value={draft.languages.length ? draft.languages : [...DEFAULT_LANGUAGES]}
                onChange={(next) => set('languages', next)}
                multiple
              />
            </Field>
          </>
        ) : null}

        {step === 1 ? (
          <>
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
                {[...new Set([...draft.skills, ...SKILL_SUGGESTIONS])].map((skill) => (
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
          </>
        ) : null}

        {step === 2 ? (
          <>
            <Field label={t('profile.goal')} error={errorText(errors.goal)}>
              <ChipSelect
                options={GOALS}
                value={draft.goal ? [draft.goal] : []}
                onChange={(next) => set('goal', next[0] ?? '')}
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
              <div className="flex flex-wrap gap-2">
                {[...new Set([...draft.interests, ...INTEREST_SUGGESTIONS])].map((interest) => (
                  <Chip
                    key={interest}
                    label={interest}
                    selected={draft.interests.includes(interest)}
                    onClick={() =>
                      set(
                        'interests',
                        draft.interests.includes(interest)
                          ? draft.interests.filter((item) => item !== interest)
                          : draft.interests.length >= 10
                            ? draft.interests
                            : [...draft.interests, interest],
                      )
                    }
                  />
                ))}
              </div>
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
          </>
        ) : null}

        {showErrors && !stepValid ? (
          <p role="alert" className="text-xs font-medium text-red-600">
            {t('onboarding.fix_fields')}
          </p>
        ) : null}
        {saveError ? (
          <p role="alert" className="rounded-2xl bg-red-50 px-3 py-2 text-xs text-red-700">
            {saveError}
          </p>
        ) : null}
      </div>

      <div className="border-t border-brand/10 px-5 py-4">
        {step < STEPS.length - 1 ? (
          <button
            type="button"
            onClick={next}
            className="w-full rounded-full bg-brand py-3.5 text-sm font-semibold text-white shadow-sm active:opacity-90"
          >
            {t('onboarding.next')}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void finish()}
            disabled={saving}
            className="w-full rounded-full bg-brand py-3.5 text-sm font-semibold text-white shadow-sm disabled:opacity-60"
          >
            {saving ? t('common.saving') : t('onboarding.finish')}
          </button>
        )}
      </div>

      <ProfileAssistant
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        draft={draft}
        onApply={(next) => setDraft(next)}
        onSaved={(saved) => {
          setProfile(saved)
          setAssistantOpen(false)
          navigate('/discover', { replace: true })
        }}
      />
    </div>
  )
}
