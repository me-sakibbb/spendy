import {
  AmountKeypad,
  Button,
  Chip,
  Field,
  Icon,
  Screen,
  ScreenHeader,
  SegmentedControl,
  TagInput,
  Text,
} from '@spendy/ui'
import { ScrollView, View } from 'react-native'

import { FormInput } from '../../components/form-input'
import type { RecurringRule } from '../../data/ledger'
import { useAppRouter, useSearchParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { LoadingBlock, RetryBlock } from '../accounts/components'
import { FormError } from '../auth/components'
import { CategoryChip, CategoryChipGroups } from '../categories/components'
import { AccountChips } from '../transactions/components'
import { KIND_OPTIONS } from '../transactions/form-hooks'
import { SchedulePicker } from './components'
import { getRecurringPreset, useRecurringEditor } from './form-hooks'
import { useRecurringRule } from './hooks'

function RecurringFormBody({
  title,
  existing,
  preset,
}: {
  title: string
  existing: RecurringRule | null
  preset?: string
}) {
  const router = useAppRouter()
  const editor = useRecurringEditor(existing, { preset })
  const { errors } = editor.form.formState

  return (
    <Screen
      className="gap-5"
      footer={
        <View className="gap-3">
          <FormError message={editor.error} />
          <Button size="lg" onPress={editor.submit} loading={editor.isSubmitting}>
            <Text>{existing ? 'Save changes' : 'Create recurring rule'}</Text>
          </Button>
        </View>
      }
    >
      <ScreenHeader
        title={title}
        onBack={() =>
          router.back(existing ? ROUTES.recurringDetail(existing.id) : ROUTES.recurring)
        }
      />

      {editor.isLoading ? (
        <LoadingBlock />
      ) : (
        <>
          <SegmentedControl
            label="Type"
            options={KIND_OPTIONS}
            value={editor.values.kind}
            onChange={editor.setKind}
          />

          <View className="items-center gap-1 py-2">
            <Text
              role="heading"
              aria-label={`Amount ${editor.amountLabel}`}
              className="text-[44px] font-bold tabular-nums leading-tight"
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {editor.amountLabel}
            </Text>
            {errors.amount?.message ? (
              <Text role="alert" className="text-destructive text-sm">
                {errors.amount.message}
              </Text>
            ) : (
              <Text className="text-muted-foreground text-xs">
                Variable bill? Enter your usual estimate — editable when confirming.
              </Text>
            )}
          </View>

          <AmountKeypad onKey={editor.pressKey} decimalDisabled={editor.decimalDisabled} />

          <FormInput
            control={editor.form.control}
            name="note"
            label="Bill name or note"
            placeholder="e.g. House rent, DESCO Electricity, Netflix"
            maxLength={200}
          />

          <Field label="Account" error={errors.accountId?.message}>
            <AccountChips
              accounts={editor.accountOptions}
              selectedId={editor.values.accountId}
              selectedAsset={editor.asset}
              onPick={editor.pickAccount}
            />
          </Field>

          <Field label="Category" error={errors.categoryId?.message}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-2"
            >
              <Chip
                label={
                  editor.categoryMode !== 'auto'
                    ? 'Auto'
                    : editor.isDetectingCategory
                      ? 'Auto · Detecting…'
                      : editor.autoDetectedName
                        ? `Auto · ${editor.autoDetectedName}`
                        : 'Auto'
                }
                selected={editor.categoryMode === 'auto'}
                onPress={editor.switchToAuto}
                leading={
                  <Icon
                    name="sparkles"
                    size={16}
                    className={
                      editor.categoryMode === 'auto'
                        ? 'text-primary-foreground'
                        : 'text-muted-foreground'
                    }
                  />
                }
              />
              {editor.categoryOptions.quick.map((category) => (
                <CategoryChip
                  key={category.id}
                  category={category}
                  selected={
                    editor.categoryMode === 'manual' && category.id === editor.values.categoryId
                  }
                  onPress={() => editor.pickCategory(category.id)}
                />
              ))}
              {editor.categoryMode === 'manual' &&
              editor.category &&
              !editor.categoryOptions.quick.some((c) => c.id === editor.values.categoryId) ? (
                <CategoryChip category={editor.category} selected onPress={() => {}} />
              ) : null}
              <Chip
                label={editor.showAllCategories ? 'Fewer' : 'All categories'}
                onPress={editor.toggleAllCategories}
              />
            </ScrollView>
            {editor.showAllCategories ? (
              <View className="pt-2">
                <CategoryChipGroups
                  groups={editor.categoryOptions.groups}
                  selectedId={editor.categoryMode === 'manual' ? editor.values.categoryId : null}
                  onPick={editor.pickCategory}
                  isExpanded={editor.categoryExpanded.isExpanded}
                  onToggle={editor.categoryExpanded.toggle}
                />
              </View>
            ) : null}
          </Field>

          <SchedulePicker editor={editor} />

          <Field label="Tags (optional)">
            <TagInput
              tags={editor.values.tags}
              query={editor.tagInput.query}
              onQueryChange={editor.tagInput.setQuery}
              suggestions={editor.tagInput.suggestions}
              onAdd={editor.tagInput.add}
              onRemove={editor.tagInput.remove}
            />
          </Field>
        </>
      )}
    </Screen>
  )
}

/** New recurring bill or income (F10). Route /recurring/new on both apps. */
export function NewRecurringScreen() {
  const preset = useSearchParam('preset')
  const title = getRecurringPreset(preset)?.title ?? 'New recurring'
  return <RecurringFormBody title={title} existing={null} preset={preset} />
}

/** Edit recurring rule (F10). Route /recurring/[id]/edit on both apps. */
export function EditRecurringScreen({ id }: { id: string }) {
  const router = useAppRouter()
  const { rule, isPending, isError, refetch } = useRecurringRule(id)

  if (isPending) {
    return (
      <Screen className="gap-5">
        <ScreenHeader title="Edit recurring" onBack={() => router.back(ROUTES.recurring)} />
        <LoadingBlock />
      </Screen>
    )
  }

  if (isError || !rule) {
    return (
      <Screen className="gap-5">
        <ScreenHeader title="Edit recurring" onBack={() => router.back(ROUTES.recurring)} />
        <RetryBlock message="Couldn't find this recurring rule." onRetry={() => void refetch()} />
      </Screen>
    )
  }

  return <RecurringFormBody title="Edit recurring" existing={rule} />
}
