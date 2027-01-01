import type { Month } from '@spendy/core'
import {
  cn,
  SegmentedControl,
  Skeleton,
  Text,
  USE_NATIVE_DRIVER,
  useReduceMotion,
} from '@spendy/ui'
import { useEffect, useRef } from 'react'
import { Animated, Easing, Pressable, View } from 'react-native'

import { SectionHeader, Tile } from '../home/components'
import { CASH_FLOW_RANGES, type CashFlowBar, type CashFlowRange, type CashFlowView } from './hooks'

const CHART_HEIGHT = 140
/** Bars of zero still show a sliver so every month reads as a month. */
const MIN_BAR = 3

function GrowBar({
  percent,
  index,
  className,
}: {
  percent: number
  index: number
  className: string
}) {
  const reduceMotion = useReduceMotion()
  const grow = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current

  useEffect(() => {
    if (reduceMotion) {
      grow.setValue(1)
      return
    }
    grow.setValue(0)
    const animation = Animated.timing(grow, {
      toValue: 1,
      duration: 460,
      delay: index * 35,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: USE_NATIVE_DRIVER,
    })
    animation.start()
    return () => animation.stop()
  }, [grow, index, reduceMotion])

  const height = Math.max(MIN_BAR, (percent / 100) * CHART_HEIGHT)
  return (
    // Classes go on an inner View: Animated.View drops className on web.
    <Animated.View
      style={{
        flex: 1,
        maxWidth: 14,
        height,
        transform: [{ scaleY: grow }],
        transformOrigin: 'bottom',
      }}
    >
      <View className={cn('flex-1 rounded-t-[4px]', className)} />
    </Animated.View>
  )
}

function MonthColumn({
  bar,
  index,
  onSelect,
}: {
  bar: CashFlowBar
  index: number
  onSelect: (month: Month) => void
}) {
  return (
    <Pressable
      role="button"
      aria-selected={bar.selected}
      aria-label={bar.a11yLabel}
      onPress={() => onSelect(bar.month)}
      className="flex-1 items-center gap-2"
    >
      <View
        className={cn(
          'w-full flex-row items-end justify-center gap-[3px] rounded-md px-0.5 pt-3',
          bar.selected && 'bg-secondary',
        )}
        style={{ height: CHART_HEIGHT + 12 }}
      >
        {bar.over ? (
          <View aria-hidden className="bg-destructive absolute top-1 h-1.5 w-1.5 rounded-full" />
        ) : null}
        <GrowBar percent={bar.incomePercent} index={index} className="bg-primary" />
        <GrowBar
          percent={bar.spendingPercent}
          index={index}
          className={bar.selected ? 'bg-foreground/45' : 'bg-foreground/20'}
        />
      </View>
      <Text
        className={cn(
          'text-[11px] font-semibold',
          bar.selected ? 'text-foreground' : 'text-muted-foreground',
        )}
      >
        {bar.label}
      </Text>
    </Pressable>
  )
}

function LegendDot({ className, label }: { className: string; label: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View className={cn('h-2 w-2 rounded-full', className)} />
      <Text className="text-muted-foreground text-xs">{label}</Text>
    </View>
  )
}

function CalloutStat({
  label,
  value,
  className,
}: {
  label: string
  value: string
  className?: string
}) {
  return (
    <View className="flex-1 gap-0.5">
      <Text className="text-muted-foreground text-xs">{label}</Text>
      <Text
        className={cn('text-[15px] font-semibold tabular-nums', className)}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
    </View>
  )
}

/** Cash flow (F26): income vs spending per month, 6 or 12 months; tap a month for its numbers. */
export function CashFlow({
  view,
  onRange,
  onSelect,
}: {
  view: CashFlowView | null
  onRange: (range: CashFlowRange) => void
  onSelect: (month: Month) => void
}) {
  return (
    <View className="gap-1">
      <SectionHeader title="Cash flow" />
      <Tile className="gap-4">
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-row gap-3">
            <LegendDot className="bg-primary" label="Income" />
            <LegendDot className="bg-foreground/30" label="Spending" />
          </View>
          <SegmentedControl
            label="Cash flow range"
            options={CASH_FLOW_RANGES}
            value={view?.range ?? '6m'}
            onChange={onRange}
            className="w-28"
          />
        </View>

        {!view ? (
          <>
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-36 w-full" />
          </>
        ) : view.isEmpty ? (
          <Text className="text-muted-foreground py-6 text-center">
            Income and spending will chart here month by month.
          </Text>
        ) : (
          <>
            {view.selected ? (
              <View className="bg-secondary/60 gap-2 rounded-md px-3.5 py-3">
                <Text className="text-[13px] font-semibold">{view.selected.title}</Text>
                <View className="flex-row gap-3">
                  <CalloutStat
                    label="In"
                    value={view.selected.incomeLabel}
                    className="text-income"
                  />
                  <CalloutStat
                    label="Out"
                    value={view.selected.spendingLabel}
                    className="text-expense"
                  />
                  <CalloutStat
                    label="Net"
                    value={view.selected.netLabel}
                    className={view.selected.netPositive ? 'text-foreground' : 'text-destructive'}
                  />
                </View>
              </View>
            ) : null}

            <View className="gap-1">
              <View className="flex-row items-center gap-2">
                <Text className="text-muted-foreground text-[11px] tabular-nums">
                  {view.maxLabel}
                </Text>
                <View className="bg-border h-px flex-1" />
              </View>
              <View className="flex-row gap-1">
                {view.bars.map((bar, i) => (
                  <MonthColumn
                    key={`${view.range}:${bar.month}`}
                    bar={bar}
                    index={i}
                    onSelect={onSelect}
                  />
                ))}
              </View>
            </View>

            <View className="border-border flex-row gap-3 border-t pt-3">
              <CalloutStat label="Total in" value={view.totalIncomeLabel} className="text-income" />
              <CalloutStat
                label="Total out"
                value={view.totalSpendingLabel}
                className="text-expense"
              />
              <CalloutStat
                label="Total net"
                value={view.totalNetLabel}
                className={view.totalNetPositive ? 'text-foreground' : 'text-destructive'}
              />
            </View>

            <View className="border-border flex-row items-center justify-between gap-3 border-t pt-3">
              <View className="gap-0.5">
                <Text className="text-muted-foreground text-xs">Average net / month</Text>
                <Text
                  className={cn(
                    'text-[15px] font-semibold tabular-nums',
                    view.averagePositive ? 'text-foreground' : 'text-destructive',
                  )}
                >
                  {view.averageLabel}
                </Text>
              </View>
              <View className="items-end gap-0.5">
                <Text className="text-muted-foreground text-right text-xs">{view.savedLabel}</Text>
                {view.rangeRateLabel ? (
                  <Text className="text-link text-xs font-semibold tabular-nums">
                    {view.rangeRateLabel}
                  </Text>
                ) : null}
              </View>
            </View>
          </>
        )}
      </Tile>
    </View>
  )
}
