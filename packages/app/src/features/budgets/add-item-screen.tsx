import type { EntryKind } from '@spendy/core'
import {
  AmountKeypad,
  Button,
  Chip,
  cn,
  Field,
  Icon,
  Input,
  Screen,
  ScreenHeader,
  SegmentedControl,
  Text,
} from '@spendy/ui'
import { Pressable, ScrollView, View } from 'react-native'

import { LoadingBlock } from '../accounts/components'
import { FormError } from '../auth/components'
import { CategoryChip, CategoryChipGroups } from '../categories/components'
import { useBudgetItemForm } from './item-form-hooks'

const ITEM_KIND_OPTIONS: readonly { value: EntryKind; label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
]

/** Add or edit a planned budget item (F18). Route /budgets/add on both apps. */
export function AddBudgetItemScreen() {
  const form = useBudgetItemForm()

  const closeAction = (
    <Pressable
      role="button"
      aria-label="Close"
      hitSlop={8}
      onPress={form.close}
      className="-mr-2 h-11 w-11 items-center justify-center rounded-md active:opacity-70"
    >
      <Icon name="x" size={22} className="text-foreground" />
    </Pressable>
  )

  return (
    <Screen
      className="gap-5"
      footer={
        <View className="gap-3">
          <FormError message={form.error} />
          {form.canRemove ? (
            <View className="flex-row gap-2">
              <Button
                variant="secondary"
                size="lg"
                className="flex-1"
                onPress={form.remove}
                loading={form.isRemoving}
                disabled={form.isSaving}
              >
                <Text>Remove</Text>
              </Button>
              <Button
                size="lg"
                className="flex-1"
                onPress={form.submit}
                loading={form.isSaving}
                disabled={form.isRemoving}
              >
                <Text>Save</Text>
              </Button>
            </View>
          ) : (
            <Button size="lg" onPress={form.submit} loading={form.isSaving}>
              <Text>Save</Text>
            </Button>
          )}
        </View>
      }
    >
      <View className="gap-0.5">
        <ScreenHeader title={form.titleText} action={closeAction} />
        <Text className="text-muted-foreground -mt-1 text-sm">{form.monthLabel}</Text>
      </View>

      {form.isLoading ? (
        <LoadingBlock />
      ) : (
        <>
          <SegmentedControl<EntryKind>
            label="Planned item kind"
            options={ITEM_KIND_OPTIONS}
            value={form.kind}
            onChange={form.setKind}
          />

          <View className="items-center gap-2 py-2">
            <Text
              role="heading"
              aria-label={`Amount ${form.amountLabel}`}
              className={cn(
                'text-[44px] font-bold tabular-nums leading-tight',
                form.kind === 'income' ? 'text-primary' : 'text-foreground',
              )}
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {form.kind === 'income' ? `+${form.amountLabel}` : form.amountLabel}
            </Text>

            {form.suggestionLabel ? (
              <Pressable
                role="button"
                onPress={form.applySuggestion}
                className="bg-secondary flex-row items-center justify-center gap-2 rounded-full px-3.5 py-1.5 active:opacity-70"
              >
                <Icon name="sparkles" size={15} className="text-foreground" />
                <Text className="text-xs font-medium tabular-nums">{form.suggestionLabel}</Text>
              </Pressable>
            ) : null}
          </View>

          <AmountKeypad onKey={form.pressKey} />

          <Field label="Title (optional)">
            <Input
              value={form.title}
              onChangeText={form.setTitle}
              placeholder="e.g. Groceries, House rent"
              maxLength={120}
            />
          </Field>

          <Field label="Category" hint={form.autoHint ?? undefined}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-2"
            >
              <Chip
                label={
                  form.categoryMode !== 'auto'
                    ? 'Auto'
                    : form.isDetectingCategory
                      ? 'Auto · Detecting…'
                      : form.autoDetectedName
                        ? `Auto · ${form.autoDetectedName}`
                        : 'Auto'
                }
                selected={form.categoryMode === 'auto'}
                onPress={form.switchToAuto}
                leading={
                  <Icon
                    name="sparkles"
                    size={16}
                    className={
                      form.categoryMode === 'auto'
                        ? 'text-primary-foreground'
                        : 'text-muted-foreground'
                    }
                  />
                }
              />
              {form.categoryOptions.quick.map((category) => (
                <CategoryChip
                  key={category.id}
                  category={category}
                  selected={form.categoryMode === 'manual' && category.id === form.categoryId}
                  onPress={() => form.pickCategory(category.id)}
                />
              ))}
              {form.categoryMode === 'manual' &&
              form.category &&
              !form.categoryOptions.quick.some((c) => c.id === form.categoryId) ? (
                <CategoryChip category={form.category} selected onPress={() => {}} />
              ) : null}
              <Chip
                label={form.showAllCategories ? 'Fewer' : 'All categories'}
                onPress={form.toggleAllCategories}
              />
            </ScrollView>
            {form.showAllCategories ? (
              <View className="pt-2">
                <CategoryChipGroups
                  groups={form.categoryOptions.groups}
                  selectedId={form.categoryMode === 'manual' ? form.categoryId : null}
                  onPick={form.pickCategory}
                  isExpanded={form.expanded.isExpanded}
                  onToggle={form.expanded.toggle}
                />
              </View>
            ) : null}
          </Field>

          {form.isRecurring ? (
            <Text className="text-muted-foreground text-center text-xs">
              From a recurring rule — changes only apply to this month.
            </Text>
          ) : null}

          {form.overflowWarning ? (
            <Text className="text-muted-foreground text-center text-xs">
              {form.overflowWarning}
            </Text>
          ) : null}
        </>
      )}
    </Screen>
  )
}
