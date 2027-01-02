import type { DayKey } from '@spendy/core'
import {
  cn,
  Icon,
  SegmentedControl,
  Skeleton,
  Text,
  USE_NATIVE_DRIVER,
  useReduceMotion,
} from '@spendy/ui'
import { useEffect, useRef } from 'react'
import { Animated, Easing, Pressable, View } from 'react-native'

import { SectionHeader, Tile } from '../home/components'
import {
  DAILY_CHART_MODES,
  type DailyChartBar,
  type DailyChartMode,
  type DailyChartView,
} from './hooks'

const CHART_HEIGHT = 112
const DASHES = 28
/** Bars of zero still show a sliver so every day reads as a day. */
const MIN_BAR = 4

function DayBar({
  bar,
  index,
  compact,
  hasSelection,
  onSelect,
}: {
  bar: DailyChartBar
  index: number
  compact: boolean
  hasSelection: boolean
  onSelect: (day: DayKey) => void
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
      duration: 380,
      delay: compact ? index * 12 : index * 35,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: USE_NATIVE_DRIVER,
    })
    animation.start()
    return () => animation.stop()
  }, [compact, grow, index, reduceMotion])

  const height = Math.max(MIN_BAR, (bar.heightPercent / 100) * CHART_HEIGHT)
  return (
    <Pressable
      role="button"
      aria-label={bar.a11yLabel}
      aria-selected={bar.selected}
      disabled={bar.isFuture}
      onPress={() => onSelect(bar.day)}
      className={cn('flex-1 items-center justify-end', bar.isFuture && 'opacity-30')}
    >
      <Animated.View
        style={{
          width: '100%',
          maxWidth: compact ? 10 : 28,
          height,
          transform: [{ scaleY: grow }],
          transformOrigin: 'bottom',
        }}
      >
        <View
          style={bar.color ? { backgroundColor: bar.color } : undefined}
          className={cn(
            'flex-1 rounded-b-sm rounded-t-md',
            !bar.color && 'bg-secondary',
            hasSelection && !bar.selected && !bar.isFuture && 'opacity-70',
          )}
        />
      </Animated.View>
    </Pressable>
  )
}

/** Dotted horizontal reference line (drawn as dots: dashed borders are unreliable on Android). */
function ReferenceLine({ percent }: { percent: number }) {
  return (
    <View
      aria-hidden
      pointerEvents="none"
      className="absolute left-0 right-0 flex-row justify-between"
      style={{ bottom: (percent / 100) * CHART_HEIGHT }}
    >
      {Array.from({ length: DASHES }, (_, i) => (
        <View key={i} className="bg-muted-foreground/50 h-px w-1.5" />
      ))}
    </View>
  )
}

/** Daily spending bar chart (Week | Month) styled after the Home dashboard's SpendRhythm. */
export function DailyBarChart({
  view,
  onMode,
  onPrevWeek,
  onNextWeek,
  onSelectDay,
}: {
  view: DailyChartView | null
  onMode: (mode: DailyChartMode) => void
  onPrevWeek: () => void
  onNextWeek: () => void
  onSelectDay: (day: DayKey) => void
}) {
  if (view?.isEmpty) return null

  const mode = view?.mode ?? 'month'

  return (
    <View className="gap-1">
      <SectionHeader title="Daily spending" />
      <Tile className="gap-4">
        {!view ? (
          <>
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-28 w-full" />
          </>
        ) : (
          <>
            <View className="flex-row items-start justify-between gap-3">
              <View className="gap-0.5">
                <Text className="text-2xl font-bold tabular-nums tracking-tight">
                  {view.totalLabel}
                </Text>
                <Text className="text-muted-foreground text-[13px] tabular-nums">
                  {view.averageLabel}
                </Text>
              </View>
              <SegmentedControl
                label="Daily chart range"
                options={DAILY_CHART_MODES}
                value={mode}
                onChange={onMode}
                className="w-32"
              />
            </View>

            <View className="flex-row items-center justify-between gap-2">
              {view.weekLabel ? (
                <View className="flex-row items-center gap-1">
                  <Pressable
                    role="button"
                    aria-label="Previous week"
                    disabled={!view.canPrevWeek}
                    onPress={onPrevWeek}
                    hitSlop={6}
                    className={cn(
                      'bg-secondary h-7 w-7 items-center justify-center rounded-full',
                      !view.canPrevWeek && 'opacity-35',
                    )}
                  >
                    <Icon name="chevron-left" size={14} className="text-foreground" />
                  </Pressable>
                  <Text className="px-1.5 text-xs font-semibold tabular-nums">
                    {view.weekLabel}
                  </Text>
                  <Pressable
                    role="button"
                    aria-label="Next week"
                    disabled={!view.canNextWeek}
                    onPress={onNextWeek}
                    hitSlop={6}
                    className={cn(
                      'bg-secondary h-7 w-7 items-center justify-center rounded-full',
                      !view.canNextWeek && 'opacity-35',
                    )}
                  >
                    <Icon name="chevron-right" size={14} className="text-foreground" />
                  </Pressable>
                </View>
              ) : (
                <View />
              )}

              {view.referenceLabel ? (
                <View className="flex-row items-center gap-1.5">
                  <View className="flex-row gap-0.5">
                    <View className="bg-muted-foreground/50 h-px w-1.5" />
                    <View className="bg-muted-foreground/50 h-px w-1.5" />
                  </View>
                  <Text className="text-muted-foreground text-xs tabular-nums">
                    {view.referenceLabel}
                  </Text>
                </View>
              ) : null}
            </View>

            <View className="gap-2">
              <View
                className={cn('flex-row', mode === 'week' ? 'gap-2' : 'gap-[2px]')}
                style={{ height: CHART_HEIGHT }}
              >
                {view.bars.map((bar, i) => (
                  <DayBar
                    key={`${mode}:${bar.day}`}
                    bar={bar}
                    index={i}
                    compact={mode === 'month'}
                    hasSelection={view.bars.some((b) => b.selected)}
                    onSelect={onSelectDay}
                  />
                ))}
                {view.referencePercent !== null ? (
                  <ReferenceLine percent={view.referencePercent} />
                ) : null}
              </View>

              {mode === 'week' ? (
                <View aria-hidden className="flex-row gap-2">
                  {view.bars.map((bar) => (
                    <View key={bar.day} className="flex-1 items-center">
                      <Text
                        className={cn(
                          'text-[11px] font-semibold',
                          bar.selected || bar.isToday ? 'text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        {bar.label}
                      </Text>
                      <Text className="text-muted-foreground text-[10px] tabular-nums">
                        {bar.dayNumberLabel}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : (
                <View aria-hidden className="flex-row justify-between">
                  {view.axisLabels.map((item) => (
                    <Text
                      key={item.index}
                      className="text-muted-foreground text-[11px] font-medium tabular-nums"
                    >
                      {item.label}
                    </Text>
                  ))}
                </View>
              )}
            </View>

            {view.selected ? (
              <View className="bg-secondary/60 flex-row items-center justify-between gap-3 rounded-md px-3.5 py-2.5">
                <View className="flex-1 gap-0.5">
                  <Text className="text-[13px] font-semibold">{view.selected.dateLabel}</Text>
                  {view.selected.topCategoryName ? (
                    <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                      Top: {view.selected.topCategoryName}
                    </Text>
                  ) : null}
                </View>
                <Text
                  className={cn(
                    'text-[14px] font-semibold tabular-nums',
                    view.selected.topCategoryName ? 'text-expense' : 'text-muted-foreground',
                  )}
                >
                  {view.selected.amountLabel}
                </Text>
              </View>
            ) : null}
          </>
        )}
      </Tile>
    </View>
  )
}
