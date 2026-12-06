import {
  nextAccountName,
  ONBOARDING_STEPS,
  onboardingSchema,
  parseAmount,
  PREFERENCE_STEP_COUNT,
  preferencesSchema,
  type AccountType,
  type OnboardingValues,
  type ThemePreference,
} from '@spendy/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { useAppRouter } from '../../lib/navigation'
import { queryKeys } from '../../lib/query-keys'
import { ROUTES } from '../../lib/routes'
import { useZodForm } from '../../lib/use-zod-form'
import { useSupabase } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { groupAssetTemplates, useAssetTemplates, type AssetTemplate } from '../catalog/hooks'
import {
  useClearPreferencesDraft,
  useSavePreferencesDraft,
  type PreferencesDraft,
} from '../preferences-draft/hooks'
import { useProfile } from '../profile/hooks'
import { useTheme } from '../theme/theme'

/**
 * - `preferences`: "Get started", before sign-up. Saves a device draft, then goes to sign-up.
 * - `complete`: after verification. Asks whatever the draft doesn't cover, then saves it all.
 */
export type OnboardingStage = 'preferences' | 'complete'

const ALL_STEPS = ONBOARDING_STEPS.map((_, i) => i)
const PREFERENCE_STEPS = ALL_STEPS.slice(0, PREFERENCE_STEP_COUNT)
const ACCOUNT_STEPS = ALL_STEPS.slice(PREFERENCE_STEP_COUNT)

function stepsFor(stage: OnboardingStage, draft: PreferencesDraft | null) {
  if (stage === 'preferences') return PREFERENCE_STEPS
  return draft?.complete ? ACCOUNT_STEPS : ALL_STEPS
}

function useCompleteOnboarding() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const clearDraft = useClearPreferencesDraft()

  return useMutation({
    mutationFn: async ({
      values,
      openingBalance,
    }: {
      values: OnboardingValues
      openingBalance: bigint
    }) => {
      const { error } = await supabase.rpc('complete_onboarding', {
        p_display_name: values.displayName,
        p_theme: values.theme,
        p_display_currency: values.displayCurrency,
        p_cloud_ai_enabled: values.cloudAiEnabled,
        p_sms_parse_mode: values.smsParseMode,
        p_template_id: values.templateId,
        p_account_name: values.accountName,
        p_opening_balance: openingBalance.toString(),
      })
      if (error) throw error
    },
    onSuccess: async () => {
      clearDraft.mutate()
      // The refreshed profile flips routing to the home screen.
      await queryClient.invalidateQueries({ queryKey: queryKeys.profile(userId) })
    },
  })
}

export function useOnboarding(stage: OnboardingStage, draft: PreferencesDraft | null) {
  const profile = useProfile().data
  const templates = useAssetTemplates()
  const router = useAppRouter()
  const { setPreview } = useTheme()
  const saveDraft = useSavePreferencesDraft()
  const complete = useCompleteOnboarding()
  const steps = stepsFor(stage, draft)
  const [index, setIndex] = useState(0)
  const step = steps[index] ?? 0
  const isLastStep = index === steps.length - 1

  const saved = draft?.preferences
  const form = useZodForm(onboardingSchema, {
    displayName: saved?.displayName ?? profile?.display_name ?? '',
    theme: saved?.theme ?? 'system',
    displayCurrency: saved?.displayCurrency ?? 'BDT',
    cloudAiEnabled: saved?.cloudAiEnabled ?? true,
    smsParseMode: saved?.smsParseMode ?? 'off',
    templateId: '',
    accountName: '',
    openingBalance: '',
  })

  // Preview the theme as soon as it's picked; the saved theme takes over afterwards.
  const theme = form.watch('theme') as ThemePreference
  useEffect(() => setPreview(theme), [theme, setPreview])
  useEffect(() => () => setPreview(null), [setPreview])

  const templateId = form.watch('templateId')
  const template = templates.data?.find((t) => t.id === templateId)
  const groupedTemplates = useMemo(
    () => groupAssetTemplates(templates.data ?? []),
    [templates.data],
  )
  const [expandedGroupType, setExpandedGroupType] = useState<AccountType | null>(null)

  function selectTemplate(next: AssetTemplate) {
    const current = form.getValues('accountName')
    const name = nextAccountName(current, template?.name ?? '', next.name)
    if (name !== current) {
      form.setValue('accountName', name, { shouldValidate: form.formState.isSubmitted })
    }
    form.setValue('templateId', next.id, { shouldValidate: true })
    setExpandedGroupType(next.type as AccountType)
  }

  const submit = () =>
    void form.handleSubmit((values) => {
      if (!template) return
      const openingBalance = parseAmount(values.openingBalance || '0', template.asset.scale)
      if (openingBalance === null) {
        form.setError('openingBalance', {
          message: `Use at most ${template.asset.scale} decimal places`,
        })
        return
      }
      complete.mutate({ values, openingBalance })
    })()

  async function next() {
    if (!(await form.trigger([...(ONBOARDING_STEPS[step] ?? [])]))) return

    if (stage === 'preferences') {
      // Saved after every step so a reload resumes with the answers so far.
      const preferences = preferencesSchema.parse(form.getValues())
      const complete = isLastStep || Boolean(draft?.complete)
      await saveDraft.mutateAsync({ preferences, complete }).catch(() => {})
      if (isLastStep) {
        router.push(ROUTES.signUp)
        return
      }
    } else if (isLastStep) {
      submit()
      return
    }
    setIndex((i) => i + 1)
  }

  function back() {
    if (index > 0) setIndex((i) => i - 1)
    else if (stage === 'preferences') router.replace(ROUTES.welcome)
  }

  return {
    form,
    step,
    position: { index, count: steps.length },
    isLastStep,
    canGoBack: index > 0 || stage === 'preferences',
    next,
    back,
    isSubmitting: complete.isPending || saveDraft.isPending,
    error: complete.error ? errorMessage(complete.error) : null,
    templates,
    groupedTemplates,
    expandedGroupType,
    setExpandedGroupType,
    template,
    selectTemplate,
  }
}
