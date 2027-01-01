import { AccountMark, AmountKeypad, BottomSheet, Button, cn, Icon, Text } from '@spendy/ui'
import type { BudgetLevel, EntryKind } from '@spendy/core'
import type { ReactNode } from 'react'
import { Pressable, ScrollView, View } from 'react-native'

import type { BudgetItem } from '../../data/ledger'
import { FormError } from '../auth/components'
import { formatBdtWhole, type RolloverItem, type SuggestionView } from './hooks'
import type { CategoryBreakdownSheetModel, OverallBudgetSheetModel } from './sheet-hooks'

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

/** Empty month (F18): create from scratch, copy last month, or use suggestions. */
export function SetupCard({
  monthLabel,
  prevMonthLabel,
  copyCount,
  suggestionCount,
  disabled,
  onCreateFromScratch,
  onCopy,
  onSuggestions,
}: {
  monthLabel: string
  prevMonthLabel: string
  copyCount: number
  suggestionCount: number
  disabled: boolean
  onCreateFromScratch: () => void
  onCopy: () => void
  onSuggestions: () => void
}) {
  return (
    <PromptCard
      title={`No budget for ${monthLabel} yet`}
      body="Create a monthly budget from scratch, copy last month, or start from suggestions."
    >
      <View className="gap-2.5">
        <Button onPress={onCreateFromScratch} disabled={disabled}>
          <Icon name="plus" size={16} className="text-primary-foreground" />
          <Text className="ml-1">Create from scratch</Text>
        </Button>
        <Button variant="secondary" onPress={onCopy} disabled={disabled || copyCount === 0}>
          <Text>
            {copyCount > 0
              ? `Copy from ${prevMonthLabel} (${copyCount})`
              : `Copy from ${prevMonthLabel}`}
          </Text>
        </Button>
        <Button
          variant="secondary"
          onPress={onSuggestions}
          disabled={disabled || suggestionCount === 0}
        >
          <Text>
            {suggestionCount > 0 ? `Suggested budget (${suggestionCount})` : 'Suggested budget'}
          </Text>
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
          <ScrollView
            className="max-h-96"
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-2.5"
          >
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

/** Set, edit, or remove the optional manual overall spending cap (F18). */
export function OverallBudgetSheet({ sheet }: { sheet: OverallBudgetSheetModel }) {
  return (
    <BottomSheet open={sheet.open} onClose={sheet.close} label={sheet.title}>
      <View className="gap-4 pb-2">
        <View className="gap-0.5">
          <Text role="heading" className="text-lg font-semibold">
            {sheet.title}
          </Text>
          <Text className="text-muted-foreground text-sm">{sheet.subtitle}</Text>
        </View>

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
          <Text className="text-muted-foreground text-center text-sm">{sheet.rolloverLabel}</Text>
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
      </View>
    </BottomSheet>
  )
}

function itemBadgeText(item: BudgetItem): string | null {
  if (item.source === 'recurring') {
    return item.occurrenceCount && item.occurrenceCount > 1
      ? `Recurring · ${item.occurrenceCount}×`
      : 'Recurring'
  }
  if (item.source === 'suggestion') return 'Suggested'
  return null
}

/** Category breakdown sheet: progress + itemized planned transactions for one category. */
export function CategoryBudgetSheet({
  sheet,
  onAddItem,
  onEditItem,
}: {
  sheet: CategoryBreakdownSheetModel
  onAddItem: (kind: EntryKind, categoryId: string) => void
  onEditItem: (item: BudgetItem) => void
}) {
  const exp = sheet.expenseRow
  const inc = sheet.incomeRow
  const title = exp ? exp.name : inc ? inc.name : ''
  const subtitle = exp ? exp.subtitle : inc ? inc.subtitle : null
  const icon = exp ? exp.icon : inc ? inc.icon : 'circle-ellipsis'
  const color = exp ? exp.color : inc ? inc.color : ''
  const items = exp ? exp.items : inc ? inc.items : []
  const kind: EntryKind = inc ? 'income' : 'expense'
  const categoryId = exp?.key ?? inc?.categoryId ?? null

  return (
    <BottomSheet open={sheet.open} onClose={sheet.close} label={`${title} planned items`}>
      <View className="gap-4 pb-2">
        <View className="flex-row items-center gap-3">
          <AccountMark icon={icon} color={color || undefined} />
          <View className="flex-1 gap-0.5">
            <Text role="heading" className="text-lg font-semibold" numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? <Text className="text-muted-foreground text-xs">{subtitle}</Text> : null}
          </View>
          <Text className="text-base font-bold tabular-nums">
            {exp ? formatBdtWhole(exp.progress.limit) : inc ? formatBdtWhole(inc.planned) : ''}
          </Text>
        </View>

        {exp ? (
          <View className="gap-1.5">
            <BudgetBar percent={exp.progress.percent} level={exp.progress.level} />
            <View className="flex-row items-center justify-between gap-2">
              <Text className="text-muted-foreground text-xs tabular-nums">
                {exp.usageShortLabel}
              </Text>
              <Text
                className={cn(
                  'text-xs font-medium tabular-nums',
                  exp.progress.remaining < 0n ? 'text-destructive' : 'text-foreground',
                )}
              >
                {exp.remainingShortLabel}
              </Text>
            </View>
            {exp.rolloverLabel ? (
              <Text className="text-muted-foreground text-xs">{exp.rolloverLabel}</Text>
            ) : null}
            {exp.overflowLabel ? (
              <Text className="text-muted-foreground text-xs">{exp.overflowLabel}</Text>
            ) : null}
          </View>
        ) : inc ? (
          <View className="gap-1.5">
            <BudgetBar percent={inc.percent} level="ok" />
            <View className="flex-row items-center justify-between gap-2">
              <Text className="text-muted-foreground text-xs tabular-nums">
                {inc.usageShortLabel}
              </Text>
              <Text className="text-primary text-xs font-medium tabular-nums">
                {inc.statusLabel}
              </Text>
            </View>
          </View>
        ) : null}

        <ScrollView className="max-h-72" nestedScrollEnabled contentContainerClassName="gap-2">
          {items.map((item) => {
            const badge = itemBadgeText(item)
            return (
              <Pressable
                key={item.id}
                role="button"
                onPress={() => onEditItem(item)}
                className="border-border flex-row items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 active:opacity-70"
              >
                <View className="flex-1 gap-0.5">
                  <Text className="font-medium" numberOfLines={1}>
                    {item.note || title}
                  </Text>
                  {badge ? <Text className="text-muted-foreground text-xs">{badge}</Text> : null}
                </View>
                <View className="flex-row items-center gap-1.5">
                  <Text
                    className={cn(
                      'font-semibold tabular-nums',
                      kind === 'income' ? 'text-primary' : 'text-foreground',
                    )}
                  >
                    {kind === 'income'
                      ? `+${formatBdtWhole(item.amountBase)}`
                      : formatBdtWhole(item.amountBase)}
                  </Text>
                  <Icon name="chevron-right" size={14} className="text-muted-foreground" />
                </View>
              </Pressable>
            )
          })}
        </ScrollView>

        {categoryId ? (
          <Button onPress={() => onAddItem(kind, categoryId)}>
            <Icon name="plus" size={16} className="text-primary-foreground" />
            <Text className="ml-1">
              {kind === 'income' ? 'Add planned income' : 'Add planned expense'}
            </Text>
          </Button>
        ) : null}
      </View>
    </BottomSheet>
  )
}
