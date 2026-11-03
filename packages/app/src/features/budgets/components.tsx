import { AccountMark, AmountKeypad, BottomSheet, Button, cn, Icon, Text } from '@spendy/ui'
import type { BudgetLevel } from '@spendy/core'
import type { ReactNode } from 'react'
import { Pressable, ScrollView, View } from 'react-native'

import { FormError } from '../auth/components'
import { CategoryChipGroups } from '../categories/components'
import type { BudgetRowView, RolloverItem, SuggestionView } from './hooks'
import type { BudgetSheetModel } from './sheet-hooks'

/** Spent share of a limit. Mint fill; red once the limit is reached (red means overspend). */
export function BudgetBar({
  percent,
  level,
  className,
  trackClassName = 'bg-secondary',
}: {
  percent: number
  level: BudgetLevel
  className?: string
  trackClassName?: string
}) {
  return (
    <View className={cn('h-2 overflow-hidden rounded-full', trackClassName, className)}>
      <View
        className={cn('h-2 rounded-full', level === 'limit' ? 'bg-destructive' : 'bg-primary')}
        style={{ width: `${percent}%` }}
      />
    </View>
  )
}

const LEVEL_LABELS: Record<BudgetLevel, string | null> = {
  ok: null,
  warning: '80% used',
  limit: 'Limit reached',
}

/** One budget with its spending (budget vs actual, F25), tappable to edit. */
export function BudgetRow({ row, onPress }: { row: BudgetRowView; onPress: () => void }) {
  const { progress } = row
  const over = progress.remaining < 0n
  const levelLabel = over ? null : LEVEL_LABELS[progress.level]

  return (
    <Pressable
      role="button"
      aria-label={`${row.name} budget: ${row.spentLabel} of ${row.limitLabel}, ${row.remainingLabel}`}
      onPress={onPress}
      className={cn(
        'bg-card border-border gap-3 rounded-lg border px-4 py-3 active:opacity-80',
        row.nested && 'ml-6',
      )}
    >
      <View className="flex-row items-center gap-3">
        <AccountMark icon={row.icon} color={row.color || undefined} />
        <View className="flex-1 gap-0.5">
          <Text className="font-medium" numberOfLines={1}>
            {row.name}
          </Text>
          {row.subtitle ? (
            <Text className="text-muted-foreground text-sm" numberOfLines={1}>
              {row.subtitle}
            </Text>
          ) : null}
        </View>
        <View className="items-end gap-0.5">
          <Text className="font-semibold tabular-nums">{row.spentLabel}</Text>
          <Text className="text-muted-foreground text-xs tabular-nums">of {row.limitLabel}</Text>
        </View>
      </View>
      <BudgetBar percent={progress.percent} level={progress.level} />
      <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Text
          className={cn(
            'text-sm tabular-nums',
            over ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {row.remainingLabel}
        </Text>
        {levelLabel ? (
          <Text
            className={cn(
              'text-sm font-medium',
              progress.level === 'limit' ? 'text-destructive' : 'text-foreground',
            )}
          >
            {levelLabel}
          </Text>
        ) : null}
      </View>
      {row.rolloverLabel ? (
        <Text className="text-muted-foreground text-xs tabular-nums">{row.rolloverLabel}</Text>
      ) : null}
      {row.overflowLabel ? (
        <Text className="text-muted-foreground text-xs">{row.overflowLabel}</Text>
      ) : null}
    </Pressable>
  )
}

/** A bordered card with a section title, used for the setup, rollover and suggestion prompts. */
function PromptCard({
  title,
  body,
  children,
}: {
  title: string
  body?: string
  children: ReactNode
}) {
  return (
    <View className="bg-card border-border gap-4 rounded-lg border p-4">
      <View className="gap-1">
        <Text role="heading" className="text-base font-semibold">
          {title}
        </Text>
        {body ? <Text className="text-muted-foreground text-sm">{body}</Text> : null}
      </View>
      {children}
    </View>
  )
}

/** Empty month (F18): copy last month, start from suggestions (F22), or start blank. */
export function SetupCard({
  monthLabel,
  prevMonthLabel,
  copyCount,
  suggestionCount,
  disabled,
  onCopy,
  onSuggestions,
  onBlank,
}: {
  monthLabel: string
  prevMonthLabel: string
  copyCount: number
  suggestionCount: number
  disabled: boolean
  onCopy: () => void
  onSuggestions: () => void
  onBlank: () => void
}) {
  return (
    <PromptCard
      title={`No budgets for ${monthLabel} yet`}
      body="Each month has its own budgets. Start from last month, from your spending, or from scratch."
    >
      <View className="gap-2.5">
        {copyCount > 0 ? (
          <Button onPress={onCopy} disabled={disabled}>
            <Text>
              Copy {prevMonthLabel} ({copyCount})
            </Text>
          </Button>
        ) : null}
        {suggestionCount > 0 ? (
          <Button
            variant={copyCount > 0 ? 'secondary' : 'default'}
            onPress={onSuggestions}
            disabled={disabled}
          >
            <Text>Use suggestions ({suggestionCount})</Text>
          </Button>
        ) : null}
        <Button variant="secondary" onPress={onBlank} disabled={disabled}>
          <Text>Start blank</Text>
        </Button>
      </View>
    </PromptCard>
  )
}

/** Month-end prompt (F21): carry each leftover or overspend into this month, or skip it. */
export function RolloverCard({
  prevMonthLabel,
  items,
  disabled,
  onDecide,
  onSkipAll,
}: {
  prevMonthLabel: string
  items: RolloverItem[]
  disabled: boolean
  onDecide: (key: string | null, accepted: boolean) => void
  onSkipAll: () => void
}) {
  return (
    <PromptCard
      title={`Wrap up ${prevMonthLabel}`}
      body="Carry what's left (or what you overspent) into this month's budget? Nothing carries over unless you choose it."
    >
      <View className="gap-3">
        {items.map((item) => (
          <View key={item.key ?? 'overall'} className="gap-2">
            <View className="flex-row items-center justify-between gap-3">
              <View className="flex-1 gap-0.5">
                <Text className="font-medium" numberOfLines={1}>
                  {item.name}
                </Text>
                <Text className="text-muted-foreground text-sm">{item.effectLabel}</Text>
              </View>
              <Text
                className={cn(
                  'font-semibold tabular-nums',
                  item.leftover < 0n ? 'text-destructive' : 'text-foreground',
                )}
              >
                {item.leftoverLabel}
              </Text>
            </View>
            <View className="flex-row gap-2">
              <Button
                size="sm"
                className="flex-1"
                disabled={disabled}
                onPress={() => onDecide(item.key, true)}
              >
                <Text>Carry over</Text>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                className="flex-1"
                disabled={disabled}
                onPress={() => onDecide(item.key, false)}
              >
                <Text>Skip</Text>
              </Button>
            </View>
          </View>
        ))}
        {items.length > 1 ? (
          <Button variant="ghost" size="sm" disabled={disabled} onPress={onSkipAll}>
            <Text className="text-link font-semibold">Skip all</Text>
          </Button>
        ) : null}
      </View>
    </PromptCard>
  )
}

/** Suggestions (F22) for budgets not set yet: accept, edit or ignore each, or accept all. */
export function SuggestionsSheet({
  open,
  onClose,
  items,
  disabled,
  onAccept,
  onEdit,
  onIgnore,
  onAcceptAll,
}: {
  open: boolean
  onClose: () => void
  items: SuggestionView[]
  disabled: boolean
  onAccept: (item: SuggestionView) => void
  onEdit: (item: SuggestionView) => void
  onIgnore: (item: SuggestionView) => void
  onAcceptAll: () => void
}) {
  return (
    <BottomSheet open={open} onClose={onClose} label="Budget suggestions">
      <View className="gap-4 pb-2">
        <View className="gap-1">
          <Text role="heading" className="text-lg font-semibold">
            Suggested budgets
          </Text>
          <Text className="text-muted-foreground text-sm">
            The typical month of your spending (median of up to 6 months), rounded.
          </Text>
        </View>
        {items.length === 0 ? (
          <Text className="text-muted-foreground">No more suggestions for this month.</Text>
        ) : (
          <ScrollView className="max-h-96" contentContainerClassName="gap-2.5">
            {items.map((item) => (
              <View
                key={item.categoryId ?? 'overall'}
                className="border-border gap-3 rounded-lg border px-4 py-3"
              >
                <View className="flex-row items-center gap-3">
                  <AccountMark icon={item.icon} color={item.color || undefined} />
                  <View className="flex-1 gap-0.5">
                    <Text className="font-medium" numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text className="text-muted-foreground text-xs">{item.basisLabel}</Text>
                  </View>
                  <Text className="font-semibold tabular-nums">{item.amountLabel}</Text>
                </View>
                <View className="flex-row gap-2">
                  <Button
                    size="sm"
                    className="flex-1"
                    disabled={disabled}
                    onPress={() => onAccept(item)}
                  >
                    <Text>Accept</Text>
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="flex-1"
                    onPress={() => onEdit(item)}
                  >
                    <Text>Edit</Text>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Ignore ${item.name} suggestion`}
                    onPress={() => onIgnore(item)}
                  >
                    <Text>Ignore</Text>
                  </Button>
                </View>
              </View>
            ))}
          </ScrollView>
        )}
        {items.length > 1 ? (
          <Button onPress={onAcceptAll} disabled={disabled}>
            <Text>Accept all ({items.length})</Text>
          </Button>
        ) : null}
      </View>
    </BottomSheet>
  )
}

/** Add or edit one budget: category picker, then the amount keypad (F18). */
export function BudgetSheet({ sheet }: { sheet: BudgetSheetModel }) {
  return (
    <BottomSheet open={sheet.open} onClose={sheet.close} label={sheet.title}>
      <View className="gap-4 pb-2">
        <View className="gap-0.5">
          <Text role="heading" className="text-lg font-semibold">
            {sheet.title}
          </Text>
          <Text className="text-muted-foreground text-sm">{sheet.subtitle}</Text>
        </View>

        {sheet.mode === 'pick' ? (
          sheet.pickGroups.length === 0 ? (
            <Text className="text-muted-foreground">Every category has a budget this month.</Text>
          ) : (
            <ScrollView className="max-h-96">
              <CategoryChipGroups
                groups={sheet.pickGroups}
                selectedId={null}
                onPick={sheet.pick}
                isExpanded={sheet.expanded.isExpanded}
                onToggle={sheet.expanded.toggle}
              />
            </ScrollView>
          )
        ) : (
          <>
            <Text
              role="heading"
              aria-label={`Amount ${sheet.amountLabel}`}
              className="text-center text-[44px] font-bold tabular-nums leading-tight"
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {sheet.amountLabel}
            </Text>

            {sheet.suggestionLabel ? (
              <Pressable
                role="button"
                onPress={sheet.applySuggestion}
                className="bg-secondary flex-row items-center justify-center gap-2 self-center rounded-full px-3.5 py-2 active:opacity-70"
              >
                <Icon name="sparkles" size={16} className="text-foreground" />
                <Text className="text-sm font-medium tabular-nums">{sheet.suggestionLabel}</Text>
              </Pressable>
            ) : null}

            {sheet.rolloverLabel ? (
              <Text className="text-muted-foreground text-center text-sm">
                {sheet.rolloverLabel}
              </Text>
            ) : null}
            {sheet.overflowWarning ? (
              <Text className="text-muted-foreground text-center text-sm">
                {sheet.overflowWarning}
              </Text>
            ) : null}

            <AmountKeypad onKey={sheet.pressKey} />
            <FormError message={sheet.error} />

            <View className="flex-row gap-2">
              {sheet.canRemove ? (
                <Button variant="secondary" className="flex-1" onPress={sheet.remove}>
                  <Text>Remove</Text>
                </Button>
              ) : null}
              <Button className="flex-1" onPress={sheet.submit} loading={sheet.isSaving}>
                <Text>Save</Text>
              </Button>
            </View>
          </>
        )}
      </View>
    </BottomSheet>
  )
}
