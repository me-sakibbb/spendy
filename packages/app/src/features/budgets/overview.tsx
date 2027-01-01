import {
  AccountMark,
  AnimatedNumber,
  Button,
  cn,
  Icon,
  PressableScale,
  ProgressRing,
  Text,
} from '@spendy/ui'
import { useState } from 'react'
import { Pressable, View } from 'react-native'

import type { BudgetItem } from '../../data/ledger'
import { SectionHeader } from '../home/components'
import { HeroShell, PACE_CLASS, PaceStrip } from '../home/hero'
import {
  formatBdt,
  formatBdtWhole,
  type BudgetHeroView,
  type BudgetRowView,
  type IncomeBudgetRowView,
  type PlannedItemView,
  type SuggestionView,
  type UnbudgetedItem,
} from './hooks'

// ---------------------------------------------------------------------------
// Month hero
// ---------------------------------------------------------------------------

/** The month's budget at a glance (F18, F19): left to spend, pace, and daily room. */
export function BudgetHero({
  view,
  onEdit,
  onSetOverall,
}: {
  view: BudgetHeroView
  onEdit: () => void
  onSetOverall: () => void
}) {
  const title = view.over ? 'Over budget by' : 'Left to spend'
  return (
    <PressableScale
      role="button"
      aria-label={`${view.title}. ${title} ${formatBdt(view.amount)}, ${view.limitLabel}. Edit`}
      onPress={view.source === 'overall' ? onEdit : onSetOverall}
      pressedScale={0.985}
    >
      <HeroShell>
        <View className="-mb-1 flex-row items-center justify-between gap-3">
          <Text className="text-hero-muted text-sm font-medium">{view.title}</Text>
          <View className="flex-row items-center gap-1">
            <Text className="text-hero-muted text-xs font-semibold">
              {view.source === 'overall' ? 'Edit' : 'From categories'}
            </Text>
            <Icon
              name={view.source === 'overall' ? 'pencil' : 'chevron-right'}
              size={13}
              className="text-hero-muted"
            />
          </View>
        </View>

        <View className="gap-0.5">
          <Text className="text-hero-muted text-[13px]">{title}</Text>
          <AnimatedNumber
            value={view.amount}
            format={formatBdt}
            className={cn(
              'text-[40px] font-bold tabular-nums leading-tight tracking-tight',
              view.over ? 'text-destructive' : 'text-hero-foreground',
            )}
            adjustsFontSizeToFit
            numberOfLines={1}
          />
          <Text className="text-hero-muted text-[13px] tabular-nums">{view.limitLabel}</Text>
        </View>

        <View className="gap-2">
          {view.elapsedPercent !== null ? (
            <PaceStrip
              percent={view.percent}
              elapsedPercent={view.elapsedPercent}
              over={view.over}
            />
          ) : (
            <View aria-hidden className="bg-hero-track h-2 overflow-hidden rounded-full">
              <View
                className={cn('h-2 rounded-full', view.over ? 'bg-destructive' : 'bg-primary')}
                style={{ width: `${view.percent}%` }}
              />
            </View>
          )}
          {view.pace || view.rolloverLabel ? (
            <View className="flex-row items-center justify-between gap-3">
              {view.pace ? (
                <Text className={cn('text-sm font-semibold', PACE_CLASS[view.pace.tone])}>
                  {view.pace.label}
                </Text>
              ) : (
                <View />
              )}
              {view.rolloverLabel ? (
                <Text className="text-hero-muted text-xs tabular-nums">{view.rolloverLabel}</Text>
              ) : null}
            </View>
          ) : null}
        </View>

        <View className="bg-hero-border h-px" />
        <View className="flex-row gap-4">
          {view.stats.map((stat) => (
            <View key={stat.label} className="flex-1 gap-0.5">
              <Text className="text-hero-muted text-[13px]">{stat.label}</Text>
              <Text
                className="text-hero-foreground text-[15px] font-semibold tabular-nums"
                numberOfLines={1}
              >
                {stat.value}
              </Text>
            </View>
          ))}
        </View>

        {view.planSummary ? (
          <>
            <View className="bg-hero-border h-px" />
            <View className="flex-row gap-3">
              <View className="flex-1 gap-0.5">
                <Text className="text-hero-muted text-[12px]">Planned income</Text>
                <Text
                  className="text-primary text-[14px] font-semibold tabular-nums"
                  numberOfLines={1}
                >
                  +{formatBdtWhole(view.planSummary.plannedIncome)}
                </Text>
              </View>
              <View className="flex-1 gap-0.5">
                <Text className="text-hero-muted text-[12px]">Planned spend</Text>
                <Text
                  className="text-hero-foreground text-[14px] font-semibold tabular-nums"
                  numberOfLines={1}
                >
                  {formatBdtWhole(view.planSummary.plannedSpending)}
                </Text>
              </View>
              <View className="flex-1 gap-0.5">
                <Text className="text-hero-muted text-[12px]">
                  {view.planSummary.projectedSavings < 0n ? 'Deficit' : 'Projected save'}
                </Text>
                <Text
                  className={cn(
                    'text-[14px] font-semibold tabular-nums',
                    view.planSummary.projectedSavings < 0n ? 'text-destructive' : 'text-primary',
                  )}
                  numberOfLines={1}
                >
                  {view.planSummary.projectedSavings < 0n
                    ? `-${formatBdtWhole(-view.planSummary.projectedSavings)}`
                    : formatBdtWhole(view.planSummary.projectedSavings)}
                </Text>
              </View>
            </View>
          </>
        ) : null}
      </HeroShell>
    </PressableScale>
  )
}

// ---------------------------------------------------------------------------
// Category budget grid (F25)
// ---------------------------------------------------------------------------

function BudgetTile({ row, onPress }: { row: BudgetRowView; onPress: () => void }) {
  const over = row.progress.remaining < 0n
  const warning = !over && row.progress.level !== 'ok'
  const countLabel =
    row.itemCount > 0 ? `${row.itemCount} ${row.itemCount === 1 ? 'item' : 'items'}` : null
  const subtitle =
    row.subtitle && countLabel ? `${row.subtitle} · ${countLabel}` : (row.subtitle ?? countLabel)

  return (
    <PressableScale
      role="button"
      aria-label={`${row.name} budget: ${row.usageShortLabel}, ${row.remainingShortLabel}. View items`}
      onPress={onPress}
      containerClassName="min-w-0 flex-1"
      className="grow"
    >
      <View
        className={cn(
          'bg-card border-border grow gap-3 rounded-lg border p-3.5',
          over && 'border-destructive/40',
        )}
      >
        <View className="flex-row items-start justify-between">
          <ProgressRing
            percent={row.progress.percent}
            color={over ? undefined : row.color || undefined}
            className={over ? 'text-destructive' : row.color ? undefined : 'text-primary'}
            size={52}
            thickness={5}
          >
            <Icon
              name={row.icon}
              size={18}
              color={over ? undefined : row.color || undefined}
              className={
                over ? 'text-destructive' : row.color ? undefined : 'text-muted-foreground'
              }
            />
          </ProgressRing>
          <Text
            className={cn(
              'text-[13px] font-semibold tabular-nums',
              over ? 'text-destructive' : warning ? 'text-foreground' : 'text-muted-foreground',
            )}
          >
            {row.progress.percent}%
          </Text>
        </View>
        <View className="gap-0.5">
          <Text className="text-[15px] font-semibold" numberOfLines={1}>
            {row.name}
          </Text>
          {subtitle ? (
            <Text className="text-muted-foreground -mt-0.5 text-[11px]" numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
          <Text
            className={cn(
              'text-[13px] font-medium tabular-nums',
              over ? 'text-destructive' : 'text-foreground',
            )}
            numberOfLines={1}
          >
            {row.remainingShortLabel}
          </Text>
          <Text className="text-muted-foreground text-xs tabular-nums" numberOfLines={1}>
            {row.usageShortLabel}
          </Text>
        </View>
        {row.overflowLabel ? (
          <View className="flex-row items-center gap-1">
            <Icon name="scale" size={12} className="text-muted-foreground" />
            <Text className="text-muted-foreground flex-1 text-[11px]" numberOfLines={2}>
              Subcategories exceed this
            </Text>
          </View>
        ) : null}
      </View>
    </PressableScale>
  )
}

function UnbudgetedTile({ item, onSet }: { item: UnbudgetedItem; onSet: () => void }) {
  return (
    <View className="min-w-0 flex-1">
      <View className="border-destructive/40 bg-card/60 grow justify-between gap-3 rounded-lg border border-dashed p-3.5">
        <View className="gap-3">
          <View className="flex-row items-start justify-between gap-2">
            <ProgressRing percent={100} className="text-destructive" size={52} thickness={5}>
              <Icon name={item.icon} size={18} className="text-destructive" />
            </ProgressRing>
            <Text className="text-destructive text-[11px] font-medium">Unbudgeted</Text>
          </View>
          <View className="gap-0.5">
            <Text className="text-[15px] font-semibold" numberOfLines={1}>
              {item.name}
            </Text>
            <Text
              className="text-destructive text-[13px] font-medium tabular-nums"
              numberOfLines={1}
            >
              {item.spentLabel}
            </Text>
            {item.suggestionLabel ? (
              <Text className="text-muted-foreground text-xs tabular-nums" numberOfLines={1}>
                {item.suggestionLabel}
              </Text>
            ) : null}
          </View>
        </View>
        <Button
          size="sm"
          variant="secondary"
          aria-label={`Set a budget for ${item.name}`}
          onPress={onSet}
        >
          <Icon name="plus" size={14} className="text-foreground" />
          <Text className="ml-0.5">Budget</Text>
        </Button>
      </View>
    </View>
  )
}

type BudgetGridCell =
  { kind: 'row'; row: BudgetRowView } | { kind: 'unbudgeted'; item: UnbudgetedItem }

/** Category budgets as two-column ring tiles, most of the screen without long rows. */
export function BudgetGrid({
  rows,
  onEdit,
  unbudgeted = [],
  onSetUnbudgeted,
}: {
  rows: BudgetRowView[]
  onEdit: (row: BudgetRowView) => void
  unbudgeted?: UnbudgetedItem[]
  onSetUnbudgeted?: (item: UnbudgetedItem) => void
}) {
  const cells: BudgetGridCell[] = [
    ...rows.map((row) => ({ kind: 'row' as const, row })),
    ...(onSetUnbudgeted ? unbudgeted.map((item) => ({ kind: 'unbudgeted' as const, item })) : []),
  ]
  const pairs: BudgetGridCell[][] = []
  for (let i = 0; i < cells.length; i += 2) pairs.push(cells.slice(i, i + 2))
  return (
    <View className="gap-2.5">
      {pairs.map((pair) => (
        <View
          key={pair
            .map((c) => (c.kind === 'row' ? c.row.budget.id : `unbudgeted:${c.item.categoryId}`))
            .join(':')}
          className="flex-row gap-2.5"
        >
          {pair.map((cell) =>
            cell.kind === 'row' ? (
              <BudgetTile
                key={cell.row.budget.id}
                row={cell.row}
                onPress={() => onEdit(cell.row)}
              />
            ) : (
              <UnbudgetedTile
                key={cell.item.categoryId}
                item={cell.item}
                onSet={() => onSetUnbudgeted!(cell.item)}
              />
            ),
          )}
          {pair.length === 1 ? <View className="min-w-0 flex-1" /> : null}
        </View>
      ))}
    </View>
  )
}

function IncomeBudgetTile({ row, onPress }: { row: IncomeBudgetRowView; onPress: () => void }) {
  const countLabel = `${row.itemCount} ${row.itemCount === 1 ? 'item' : 'items'}`
  const subtitle = row.subtitle ? `${row.subtitle} · ${countLabel}` : countLabel
  return (
    <PressableScale
      role="button"
      aria-label={`${row.name} planned income: ${row.usageShortLabel}, ${row.statusLabel}. View items`}
      onPress={onPress}
      containerClassName="min-w-0 flex-1"
      className="grow"
    >
      <View className="bg-card border-border grow gap-3 rounded-lg border p-3.5">
        <View className="flex-row items-start justify-between">
          <ProgressRing
            percent={row.percent}
            color={row.color || undefined}
            className={row.color ? undefined : 'text-primary'}
            size={52}
            thickness={5}
          >
            <Icon
              name={row.icon}
              size={18}
              color={row.color || undefined}
              className={row.color ? undefined : 'text-primary'}
            />
          </ProgressRing>
          <Text className="text-primary text-[13px] font-semibold tabular-nums">
            {row.percent}%
          </Text>
        </View>
        <View className="gap-0.5">
          <Text className="text-[15px] font-semibold" numberOfLines={1}>
            {row.name}
          </Text>
          <Text className="text-muted-foreground -mt-0.5 text-[11px]" numberOfLines={1}>
            {subtitle}
          </Text>
          <Text className="text-primary text-[13px] font-medium tabular-nums" numberOfLines={1}>
            {row.statusLabel}
          </Text>
          <Text className="text-muted-foreground text-xs tabular-nums" numberOfLines={1}>
            {row.usageShortLabel}
          </Text>
        </View>
      </View>
    </PressableScale>
  )
}

/** Planned income categories as two-column ring tiles (received vs planned). */
export function IncomeBudgetGrid({
  rows,
  onSelect,
}: {
  rows: IncomeBudgetRowView[]
  onSelect: (row: IncomeBudgetRowView) => void
}) {
  const pairs: IncomeBudgetRowView[][] = []
  for (let i = 0; i < rows.length; i += 2) pairs.push(rows.slice(i, i + 2))
  return (
    <View className="gap-2.5">
      {pairs.map((pair) => (
        <View key={pair.map((r) => r.categoryId).join(':')} className="flex-row gap-2.5">
          {pair.map((row) => (
            <IncomeBudgetTile key={row.categoryId} row={row} onPress={() => onSelect(row)} />
          ))}
          {pair.length === 1 ? <View className="min-w-0 flex-1" /> : null}
        </View>
      ))}
    </View>
  )
}

const PLANNED_COLLAPSED_COUNT = 6

/** All planned transactions (expenses and incomes) logged for the month. */
export function PlannedItemsList({
  items,
  onEdit,
  onAdd,
  defaultExpanded = false,
}: {
  items: PlannedItemView[]
  onEdit: (item: BudgetItem) => void
  onAdd?: () => void
  defaultExpanded?: boolean
}) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  if (items.length === 0) return null
  const visible = expanded ? items : items.slice(0, PLANNED_COLLAPSED_COUNT)

  return (
    <View className="gap-1">
      <SectionHeader
        title={`Planned items (${items.length})`}
        actionLabel={onAdd ? 'Add' : undefined}
        onAction={onAdd}
      />
      <View className="bg-card border-border rounded-lg border px-4 py-1">
        {visible.map((entry, i) => (
          <Pressable
            key={entry.item.id}
            role="button"
            onPress={() => onEdit(entry.item)}
            className={cn(
              'flex-row items-center gap-3 py-3 active:opacity-70',
              i > 0 && 'border-border border-t',
            )}
          >
            <AccountMark icon={entry.icon} color={entry.color || undefined} />
            <View className="flex-1 gap-0.5">
              <Text className="font-medium" numberOfLines={1}>
                {entry.item.note || entry.categoryName}
              </Text>
              <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                {entry.item.note
                  ? entry.badgeLabel
                    ? `${entry.categoryName} · ${entry.badgeLabel}`
                    : entry.categoryName
                  : (entry.badgeLabel ??
                    (entry.item.kind === 'income' ? 'Planned income' : 'Planned expense'))}
              </Text>
            </View>
            <Text
              className={cn(
                'font-semibold tabular-nums',
                entry.item.kind === 'income' ? 'text-primary' : 'text-foreground',
              )}
            >
              {entry.amountLabel}
            </Text>
          </Pressable>
        ))}
        {items.length > PLANNED_COLLAPSED_COUNT ? (
          <Pressable
            role="button"
            onPress={() => setExpanded((prev) => !prev)}
            className="border-border items-center border-t py-2.5 active:opacity-70"
          >
            <Text className="text-link text-sm font-semibold">
              {expanded ? 'Show less' : `Show all (${items.length})`}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

// ---------------------------------------------------------------------------
// Unbudgeted spending and starter suggestions
// ---------------------------------------------------------------------------

/** Categories with spending this month and no budget, each one tap from a budget. */
export function UnbudgetedList({
  items,
  onSet,
}: {
  items: UnbudgetedItem[]
  onSet: (item: UnbudgetedItem) => void
}) {
  if (items.length === 0) return null
  return (
    <View className="gap-1">
      <SectionHeader title="Not budgeted yet" />
      <View className="bg-card border-border rounded-lg border px-4 py-1">
        {items.map((item, i) => (
          <View
            key={item.categoryId}
            className={cn('flex-row items-center gap-3 py-3', i > 0 && 'border-border border-t')}
          >
            <AccountMark icon={item.icon} color={item.color || undefined} />
            <View className="flex-1 gap-0.5">
              <Text className="font-medium" numberOfLines={1}>
                {item.name}
              </Text>
              <Text className="text-muted-foreground text-xs tabular-nums" numberOfLines={1}>
                {item.suggestionLabel
                  ? `${item.spentLabel} · ${item.suggestionLabel}`
                  : item.spentLabel}
              </Text>
            </View>
            <Button
              size="sm"
              variant="secondary"
              aria-label={`Set a budget for ${item.name}`}
              onPress={() => onSet(item)}
            >
              <Icon name="plus" size={16} className="text-foreground" />
              <Text className="ml-0.5">Budget</Text>
            </Button>
          </View>
        ))}
      </View>
    </View>
  )
}

/** The first few suggested budgets (F22), inline while no category budget is set. */
export function StarterSuggestions({
  items,
  total,
  disabled,
  onAccept,
  onEdit,
  onSeeAll,
}: {
  items: SuggestionView[]
  /** All open suggestions, for "See all". */
  total: number
  disabled: boolean
  onAccept: (item: SuggestionView) => void
  onEdit: (item: SuggestionView) => void
  onSeeAll: () => void
}) {
  if (items.length === 0) return null
  return (
    <View className="gap-1">
      <SectionHeader
        title="Suggested for you"
        actionLabel={total > items.length ? `See all ${total}` : undefined}
        onAction={total > items.length ? onSeeAll : undefined}
      />
      <View className="bg-card border-border gap-1 rounded-lg border px-4 py-2">
        <View className="flex-row items-center gap-1.5 pb-1 pt-1.5">
          <Icon name="sparkles" size={14} className="text-link" />
          <Text className="text-muted-foreground flex-1 text-xs">
            Based on what you usually spend in a month.
          </Text>
        </View>
        {items.map((item) => (
          <View key={item.categoryId ?? 'overall'} className="flex-row items-center gap-3 py-2.5">
            <Pressable
              role="button"
              aria-label={`Edit ${item.name} suggestion, ${item.amountLabel}`}
              onPress={() => onEdit(item)}
              className="flex-1 flex-row items-center gap-3 active:opacity-70"
            >
              <AccountMark icon={item.icon} color={item.color || undefined} />
              <View className="flex-1 gap-0.5">
                <Text className="font-medium" numberOfLines={1}>
                  {item.name}
                </Text>
                <Text className="text-muted-foreground text-xs">{item.basisLabel}</Text>
              </View>
              <Text className="font-semibold tabular-nums">{item.amountLabel}</Text>
            </Pressable>
            <Button
              size="sm"
              disabled={disabled}
              aria-label={`Accept ${item.name} budget of ${item.amountLabel}`}
              onPress={() => onAccept(item)}
            >
              <Icon name="check" size={16} className="text-primary-foreground" />
            </Button>
          </View>
        ))}
      </View>
    </View>
  )
}
