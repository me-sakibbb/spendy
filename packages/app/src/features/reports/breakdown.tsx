import type { ReportKind } from '@spendy/core'
import { AccountMark, cn, DonutChart, Icon, SegmentedControl, Skeleton, Text } from '@spendy/ui'
import { useState } from 'react'
import { Pressable, View } from 'react-native'

import { SectionHeader, Tile } from '../home/components'
import type { BreakdownRowView, BreakdownView, DeltaTone } from './hooks'

const KIND_OPTIONS = [
  { value: 'expense', label: 'Spending' },
  { value: 'income', label: 'Income' },
] as const

const DELTA_CLASS: Record<DeltaTone, string> = {
  good: 'text-income',
  bad: 'text-expense',
  neutral: 'text-muted-foreground',
}

function ShareBar({ percent, color }: { percent: number; color: string }) {
  return (
    <View aria-hidden className="bg-secondary h-1.5 overflow-hidden rounded-full">
      <View
        className="h-1.5 rounded-full"
        style={{ width: `${Math.max(percent, 1.5)}%`, backgroundColor: color }}
      />
    </View>
  )
}

function CategoryRow({
  row,
  onOpen,
  onToggle,
  onActive,
}: {
  row: BreakdownRowView
  onOpen: (categoryId: string) => void
  onToggle: (categoryId: string) => void
  onActive: (key: string | null) => void
}) {
  const expandable = row.children.length > 0
  return (
    <View className="gap-1">
      <View className="flex-row items-center">
        <Pressable
          role="button"
          aria-label={`${row.a11yLabel}. Show transactions`}
          onPress={() => onOpen(row.categoryId)}
          onPressIn={() => onActive(row.key)}
          onPressOut={() => onActive(null)}
          onHoverIn={() => onActive(row.key)}
          onHoverOut={() => onActive(null)}
          className="active:bg-secondary/60 -mx-2 flex-1 flex-row items-center gap-3 rounded-md px-2 py-2"
        >
          <AccountMark icon={row.icon} color={row.color} />
          <View className="flex-1 gap-1.5">
            <View className="flex-row items-baseline justify-between gap-3">
              <Text className="shrink font-medium" numberOfLines={1}>
                {row.name}
              </Text>
              <Text className="font-semibold tabular-nums">{row.amountLabel}</Text>
            </View>
            <ShareBar percent={row.sharePercent} color={row.color} />
            <View className="flex-row items-center justify-between gap-3">
              <Text className="text-muted-foreground text-xs tabular-nums">{row.shareLabel}</Text>
              {row.delta ? (
                <Text
                  className={cn('text-xs font-medium tabular-nums', DELTA_CLASS[row.delta.tone])}
                >
                  {row.delta.label}
                </Text>
              ) : null}
            </View>
          </View>
        </Pressable>
        {expandable ? (
          <Pressable
            role="button"
            aria-expanded={row.expanded}
            aria-label={`${row.expanded ? 'Hide' : 'Show'} ${row.name} subcategories`}
            hitSlop={4}
            onPress={() => onToggle(row.categoryId)}
            className="-mr-2 ml-1 h-11 w-9 items-center justify-center rounded-md active:opacity-60"
          >
            <Icon
              name={row.expanded ? 'chevron-up' : 'chevron-down'}
              size={18}
              className="text-muted-foreground"
            />
          </Pressable>
        ) : null}
      </View>

      {row.expanded ? (
        <View className="border-border ml-[52px] gap-0.5 border-l pl-3">
          {row.children.map((child) => (
            <Pressable
              key={child.key}
              role="button"
              aria-label={`${child.name}: ${child.amountLabel}, ${child.shareLabel} of ${row.name}`}
              onPress={() => onOpen(child.categoryId)}
              className="active:bg-secondary/60 -mr-2 min-h-11 flex-row items-center gap-2.5 rounded-md py-1.5 pr-2"
            >
              <View className="h-2 w-2 rounded-full" style={{ backgroundColor: row.color }} />
              <Text className="flex-1 text-[14px]" numberOfLines={1}>
                {child.name}
              </Text>
              <Text className="text-muted-foreground text-xs tabular-nums">{child.shareLabel}</Text>
              <Text className="w-20 text-right text-[14px] font-medium tabular-nums">
                {child.amountLabel}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  )
}

/** Category breakdown (F24): share ring plus ranked list, each row drilling into Activity. */
export function CategoryBreakdown({
  view,
  onKind,
  onOpen,
  onToggle,
  onShowAll,
}: {
  view: BreakdownView | null
  onKind: (kind: ReportKind) => void
  onOpen: (categoryId: string) => void
  onToggle: (categoryId: string) => void
  onShowAll: () => void
}) {
  // Which slice to light up while a row is held (UI state only).
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const kind = view?.kind ?? 'expense'
  const sliceKeys = new Set(view?.slices.map((s) => s.key))
  // Rows folded into the "Other" slice light that slice up.
  const setActive = (key: string | null) =>
    setActiveKey(key === null ? null : sliceKeys.has(key) ? key : 'other')

  return (
    <View className="gap-1">
      <SectionHeader title="Categories" />
      <Tile className="gap-5">
        <SegmentedControl
          label="Breakdown type"
          options={KIND_OPTIONS}
          value={kind}
          onChange={onKind}
        />

        {!view ? (
          <View className="items-center gap-5">
            <Skeleton className="h-44 w-44 rounded-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </View>
        ) : view.isEmpty ? (
          <View className="items-center gap-2 py-6">
            <View className="bg-secondary h-12 w-12 items-center justify-center rounded-full">
              <Icon name="chart-pie" size={22} className="text-muted-foreground" />
            </View>
            <Text className="text-muted-foreground text-center">
              {kind === 'expense' ? 'No spending this month.' : 'No income this month.'}
            </Text>
          </View>
        ) : (
          <>
            <View className="items-center">
              <DonutChart segments={view.slices} activeKey={activeKey} label={view.donutLabel}>
                <Text className="text-muted-foreground text-xs font-medium">
                  {kind === 'expense' ? 'Spent' : 'Earned'}
                </Text>
                <Text
                  className="max-w-32 text-xl font-bold tabular-nums tracking-tight"
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {view.totalLabel}
                </Text>
                <Text className="text-muted-foreground text-xs">{view.countLabel}</Text>
              </DonutChart>
            </View>

            <View className="gap-1">
              {view.rows.map((row) => (
                <CategoryRow
                  key={row.key}
                  row={row}
                  onOpen={onOpen}
                  onToggle={onToggle}
                  onActive={setActive}
                />
              ))}
            </View>

            {view.hiddenCount > 0 || view.comparisonLabel ? (
              <View className="-mt-2 flex-row items-center justify-between gap-3">
                {view.comparisonLabel ? (
                  <Text className="text-muted-foreground text-xs">
                    Changes {view.comparisonLabel}
                  </Text>
                ) : (
                  <View />
                )}
                {view.hiddenCount > 0 ? (
                  <Pressable
                    role="button"
                    onPress={onShowAll}
                    hitSlop={8}
                    className="h-11 flex-row items-center gap-0.5 active:opacity-70"
                  >
                    <Text className="text-link text-sm font-semibold">
                      Show {view.hiddenCount} more
                    </Text>
                    <Icon name="chevron-down" size={16} className="text-link" />
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </>
        )}
      </Tile>
    </View>
  )
}
