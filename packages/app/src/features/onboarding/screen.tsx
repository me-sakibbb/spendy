import {
  ACCOUNT_TYPE_LABELS,
  DISPLAY_CURRENCIES,
  SMS_PARSE_MODES,
  THEMES,
  type AccountType,
  type OnboardingInput,
  type OnboardingValues,
  type SmsParseMode,
} from '@spendy/core'
import { AccountMark, Button, Chip, Choice, cn, Field, Screen, Switch, Text } from '@spendy/ui'
import { ActivityIndicator, Platform, View } from 'react-native'
import { Controller, type Control } from 'react-hook-form'

import { FormInput } from '../../components/form-input'
import { useServices } from '../../provider/services'
import { FormError } from '../auth/components'
import type { AssetTemplate } from '../catalog/hooks'
import { SplashView } from '../../components/status-views'
import { usePreferencesDraft, type PreferencesDraft } from '../preferences-draft/hooks'
import { useOnboarding, type OnboardingStage } from './hooks'

type FormControl = Control<OnboardingInput, unknown, OnboardingValues>

const THEME_LABELS = {
  system: { title: 'Match my device', description: 'Switches with your phone or browser' },
  light: { title: 'Light', description: 'Bright and crisp' },
  dark: { title: 'Dark', description: 'Easy on the eyes at night' },
} as const

const CURRENCY_LABELS = {
  BDT: 'Bangladeshi Taka (৳)',
  USD: 'US Dollar ($)',
} as const

const SMS_MODE_LABELS: Record<SmsParseMode, { title: string; description: string }> = {
  ai: {
    title: 'Smart AI',
    description: 'Reads bank & bKash SMS with AI for accurate titles, fees & categories',
  },
  on_device: {
    title: 'Private (on-device)',
    description: 'Matches common bank & bKash formats locally — SMS text never leaves your phone',
  },
  off: {
    title: 'Off',
    description: "Don't read SMS — log transactions manually",
  },
}

/** "Get started": preferences before sign-up (route /get-started). */
export function GetStartedScreen() {
  return <OnboardingLoader stage="preferences" />
}

/** After verification: whatever "Get started" didn't cover, then the first account. */
export function OnboardingScreen() {
  return <OnboardingLoader stage="complete" />
}

/** The form's starting values come from the device draft, so wait for it once. */
function OnboardingLoader({ stage }: { stage: OnboardingStage }) {
  const draft = usePreferencesDraft()
  if (draft.isPending) return <SplashView />
  return <OnboardingFlow stage={stage} draft={draft.data ?? null} />
}

function OnboardingFlow({
  stage,
  draft,
}: {
  stage: OnboardingStage
  draft: PreferencesDraft | null
}) {
  const onboarding = useOnboarding(stage, draft)
  const { form, step, position, isLastStep, canGoBack, next, back, isSubmitting, error } =
    onboarding
  const finishLabel = stage === 'preferences' ? 'Continue' : 'Start using Spendy'

  return (
    <Screen
      className="gap-6"
      footer={
        <View className="gap-3">
          <FormError message={error} />
          <View className="flex-row gap-3">
            {canGoBack ? (
              <Button variant="secondary" size="lg" className="flex-1" onPress={back}>
                <Text>Back</Text>
              </Button>
            ) : null}
            <Button size="lg" className="flex-[2]" onPress={next} loading={isSubmitting}>
              <Text>{isLastStep ? finishLabel : 'Continue'}</Text>
            </Button>
          </View>
        </View>
      }
    >
      {position.count > 1 ? <Progress {...position} /> : null}
      {step === 0 ? <NameStep control={form.control} onSubmit={next} /> : null}
      {step === 1 ? <ThemeStep control={form.control} /> : null}
      {step === 2 ? <PreferencesStep control={form.control} /> : null}
      {step === 3 ? (
        <AccountStep
          control={form.control}
          templates={onboarding.templates}
          groupedTemplates={onboarding.groupedTemplates}
          expandedGroupType={onboarding.expandedGroupType}
          onExpandGroup={onboarding.setExpandedGroupType}
          selected={onboarding.template}
          onSelect={onboarding.selectTemplate}
          onSubmit={next}
        />
      ) : null}
    </Screen>
  )
}

function Progress({ index, count }: { index: number; count: number }) {
  return (
    <View className="gap-2">
      <Text className="text-muted-foreground text-sm font-medium">
        Step {index + 1} of {count}
      </Text>
      <View className="flex-row gap-1.5">
        {Array.from({ length: count }, (_, i) => (
          <View
            key={i}
            className={cn('h-1.5 flex-1 rounded-full', i <= index ? 'bg-primary' : 'bg-secondary')}
          />
        ))}
      </View>
    </View>
  )
}

function StepHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <View className="gap-2">
      <Text role="heading" className="text-[22px] font-semibold leading-tight tracking-tight">
        {title}
      </Text>
      <Text className="text-muted-foreground">{subtitle}</Text>
    </View>
  )
}

function NameStep({ control, onSubmit }: { control: FormControl; onSubmit: () => void }) {
  return (
    <>
      <StepHeader title="What should we call you?" subtitle="This is only shown to you." />
      <FormInput
        control={control}
        name="displayName"
        label="Your name"
        placeholder="e.g. Rina"
        autoComplete="name"
        textContentType="name"
        autoFocus
        onSubmitEditing={onSubmit}
      />
    </>
  )
}

function ThemeStep({ control }: { control: FormControl }) {
  return (
    <>
      <StepHeader title="Pick a look" subtitle="You can change this any time in Settings." />
      <Controller
        control={control}
        name="theme"
        render={({ field }) => (
          <View role="radiogroup" className="gap-2.5">
            {THEMES.map((theme) => (
              <Choice
                key={theme}
                selected={field.value === theme}
                onPress={() => field.onChange(theme)}
                {...THEME_LABELS[theme]}
              />
            ))}
          </View>
        )}
      />
    </>
  )
}

function PreferencesStep({ control }: { control: FormControl }) {
  const showSmsOption = Platform.OS === 'android' || Boolean(useServices().smsReader)

  return (
    <>
      <StepHeader
        title="A couple of preferences"
        subtitle="Totals are always kept in BDT. Pick how you'd like to see them."
      />
      <Controller
        control={control}
        name="displayCurrency"
        render={({ field }) => (
          <Field label="Show totals in">
            <View role="radiogroup" className="gap-2.5">
              {DISPLAY_CURRENCIES.map((code) => (
                <Choice
                  key={code}
                  selected={field.value === code}
                  onPress={() => field.onChange(code)}
                  title={CURRENCY_LABELS[code]}
                />
              ))}
            </View>
          </Field>
        )}
      />
      <Controller
        control={control}
        name="cloudAiEnabled"
        render={({ field }) => (
          <View className="bg-card border-border flex-row items-center gap-4 rounded-lg border p-4">
            <View className="flex-1 gap-1">
              <Text className="font-medium">Smart suggestions</Text>
              <Text className="text-muted-foreground text-sm">
                Uses cloud AI to read things like "Lunch 250 bkash". Only the text you type is sent,
                never your balances.
              </Text>
            </View>
            <Switch
              checked={field.value}
              onCheckedChange={field.onChange}
              aria-label="Smart suggestions"
            />
          </View>
        )}
      />
      {showSmsOption ? (
        <Controller
          control={control}
          name="smsParseMode"
          render={({ field }) => (
            <Field label="Read bank & bKash SMS (optional)">
              <View role="radiogroup" className="gap-2.5">
                {SMS_PARSE_MODES.map((mode) => (
                  <Choice
                    key={mode}
                    selected={field.value === mode}
                    onPress={() => field.onChange(mode)}
                    {...SMS_MODE_LABELS[mode]}
                  />
                ))}
              </View>
            </Field>
          )}
        />
      ) : null}
    </>
  )
}

type AccountStepProps = {
  control: FormControl
  templates: ReturnType<typeof useOnboarding>['templates']
  groupedTemplates: ReturnType<typeof useOnboarding>['groupedTemplates']
  expandedGroupType: AccountType | null
  onExpandGroup: (type: AccountType | null) => void
  selected: AssetTemplate | undefined
  onSelect: (template: AssetTemplate) => void
  onSubmit: () => void
}

function AccountStep({
  control,
  templates,
  groupedTemplates,
  expandedGroupType,
  onExpandGroup,
  selected,
  onSelect,
  onSubmit,
}: AccountStepProps) {
  return (
    <>
      <StepHeader
        title="Add your first account"
        subtitle="Where do you keep money day to day? You can add more later."
      />
      <Controller
        control={control}
        name="templateId"
        render={({ fieldState }) => (
          <Field error={fieldState.error?.message}>
            {templates.isPending ? (
              <ActivityIndicator className="text-primary" />
            ) : templates.isError ? (
              <View className="items-start gap-2">
                <Text className="text-destructive">Couldn't load account types.</Text>
                <Button variant="secondary" size="sm" onPress={() => void templates.refetch()}>
                  <Text>Try again</Text>
                </Button>
              </View>
            ) : (
              <View role="radiogroup" className="gap-2.5">
                {groupedTemplates.topLevelEntries.map((entry) => {
                  if (entry.kind === 'single') {
                    return (
                      <Choice
                        key={entry.template.id}
                        selected={selected?.id === entry.template.id}
                        onPress={() => {
                          onExpandGroup(null)
                          onSelect(entry.template)
                        }}
                        title={entry.template.name}
                        description={entry.template.asset.code}
                        leading={
                          <AccountMark icon={entry.template.icon} color={entry.template.color} />
                        }
                      />
                    )
                  }

                  const isExpanded = expandedGroupType === entry.type
                  const isGroupSelected = selected?.type === entry.type
                  const named = groupedTemplates.namedTemplatesForType(entry.type)
                  const generic = groupedTemplates.genericTemplateForType(entry.type)

                  return (
                    <View key={`group-${entry.type}`} className="gap-2">
                      <Choice
                        selected={isExpanded || isGroupSelected}
                        onPress={() =>
                          onExpandGroup(isExpanded && !isGroupSelected ? null : entry.type)
                        }
                        title={entry.title}
                        description={
                          isGroupSelected && selected
                            ? `Selected: ${selected.name}`
                            : entry.subtitle
                        }
                        leading={<AccountMark icon={entry.icon} color={entry.color} />}
                      />
                      {isExpanded ? (
                        <View className="bg-secondary/50 border-border flex-row flex-wrap gap-2 rounded-lg border p-3">
                          {named.map((preset) => (
                            <Chip
                              key={preset.id}
                              label={preset.name}
                              selected={selected?.id === preset.id}
                              onPress={() => onSelect(preset)}
                            />
                          ))}
                          {generic ? (
                            <Chip
                              label={`Custom ${ACCOUNT_TYPE_LABELS[entry.type].toLowerCase()}`}
                              selected={selected?.id === generic.id}
                              onPress={() => onSelect(generic)}
                            />
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  )
                })}
              </View>
            )}
          </Field>
        )}
      />
      {selected ? (
        <View className="gap-4">
          <FormInput control={control} name="accountName" label="Account name" />
          <FormInput
            control={control}
            name="openingBalance"
            label={`Current balance (${selected.asset.code})`}
            hint="What's in it right now. Leave empty for 0."
            placeholder="0"
            keyboardType="decimal-pad"
            inputMode="decimal"
            className="tabular-nums"
            onSubmitEditing={onSubmit}
          />
        </View>
      ) : null}
    </>
  )
}
