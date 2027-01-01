import type { DayKey } from '@spendy/core'
import { cn, LineChart, SegmentedControl, Text } from '@spendy/ui'
import { Pressable, View } from 'react-native'

import { SectionHeader, Tile } from '../home/components'
import {
  NET_WORTH_RANGES,
  type NetWorthGraphView,
  type NetWorthPointView,
  type NetWorthRange,
} from './hooks'

const MAX_TAP_TARGETS = 30

function tapBuckets(points: readonly NetWorthPointView[]): NetWorthPointView[] {
  if (points.length <= MAX_TAP_TARGETS) return [...points]
  return Array.from({ length: MAX_TAP_TARGETS }, (_, i) => {
    const idx = Math.round((i / (MAX_TAP_TARGETS - 1)) * (points.length - 1))
    return points[idx]!
  })
}

/** Net worth over time (F40): daily intervals reconstructed from live net worth and daily_totals. */
export function NetWorthChart({
  view,
  onRange,
  onSelect,
}: {
  view: NetWorthGraphView | null
  onRange: (range: NetWorthRange) => void
  onSelect: (day: DayKey) => void
}) {
  if (!view || view.points.length < 2) return null
  const buckets = tapBuckets(view.points)

  return (
    <View className="gap-1">
      <SectionHeader title="Net worth" />
      <Tile className="gap-4">
        <>
          <View className="flex-row items-start justify-between gap-3">
            <View className="flex-1 gap-0.5">
              <Text
                className="text-2xl font-bold tabular-nums tracking-tight"
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {view.currentLabel}
              </Text>
              <View className="flex-row items-center gap-1.5">
                <Text
                  className={cn(
                    'text-[13px] font-semibold tabular-nums',
                    view.changePositive ? 'text-income' : 'text-expense',
                  )}
                >
                  {view.changeLabel}
                </Text>
                {view.changePercentLabel ? (
                  <Text className="text-muted-foreground text-xs tabular-nums">
                    ({view.changePercentLabel})
                  </Text>
                ) : null}
              </View>
            </View>
            <SegmentedControl
              label="Net worth range"
              options={NET_WORTH_RANGES}
              value={view.range}
              onChange={onRange}
              className="w-36"
            />
          </View>

          {view.selected ? (
            <View className="bg-secondary/60 flex-row items-center justify-between gap-3 rounded-md px-3.5 py-2.5">
              <View className="gap-0.5">
                <Text className="text-[13px] font-semibold">{view.selected.title}</Text>
                {view.selected.changeLabel ? (
                  <Text
                    className={cn(
                      'text-xs font-medium tabular-nums',
                      view.selected.changePositive ? 'text-income' : 'text-expense',
                    )}
                  >
                    {view.selected.changeLabel} vs prev day
                  </Text>
                ) : null}
              </View>
              <Text className="text-[15px] font-semibold tabular-nums">
                {view.selected.valueLabel}
              </Text>
            </View>
          ) : null}

          <View className="gap-1.5">
            <View className="flex-row items-center justify-between">
              <Text className="text-muted-foreground text-[11px] tabular-nums">
                {view.maxLabel}
              </Text>
              <Text className="text-muted-foreground text-[11px] tabular-nums">
                {view.minLabel}
              </Text>
            </View>

            <View className="relative">
              <LineChart
                points={view.points.map((p) => ({ key: p.day, value: p.value }))}
                activeIndex={view.activeIndex}
                height={132}
                showDots={false}
                className="text-primary"
              />
              <View className="absolute inset-0 flex-row">
                {buckets.map((b) => (
                  <Pressable
                    key={b.day}
                    role="button"
                    aria-label={b.a11yLabel}
                    onPress={() => onSelect(b.day)}
                    className="flex-1"
                  />
                ))}
              </View>
            </View>

            <View className="flex-row justify-between">
              {view.axisLabels.map((label, i) => (
                <Text
                  key={`${label}-${i}`}
                  className="text-muted-foreground text-[11px] font-medium tabular-nums"
                >
                  {label}
                </Text>
              ))}
            </View>
          </View>

          <Text className="text-muted-foreground text-[11px]">
            {view.hasMissingRates
              ? 'Partial: some live asset rates are unavailable · recorded daily'
              : 'Recorded daily'}
          </Text>
        </>
      </Tile>
    </View>
  )
}
