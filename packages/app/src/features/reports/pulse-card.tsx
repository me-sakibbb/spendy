import { cn, Icon, Skeleton, Text } from '@spendy/ui'
import { View } from 'react-native'

import { SectionHeader, Tile } from '../home/components'
import type { DeltaTone, PulseView } from './hooks'

const DELTA_CLASS: Record<DeltaTone, string> = {
  good: 'text-income',
  bad: 'text-expense',
  neutral: 'text-muted-foreground',
}

function PulseStat({
  label,
  value,
  sublabel,
  valueClassName,
  sublabelClassName,
}: {
  label: string
  value: string
  sublabel?: string | null
  valueClassName?: string
  sublabelClassName?: string
}) {
  return (
    <View className="flex-1 gap-0.5">
      <Text className="text-muted-foreground text-xs">{label}</Text>
      <Text
        className={cn('text-[16px] font-semibold tabular-nums tracking-tight', valueClassName)}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      {sublabel ? (
        <Text
          className={cn('text-muted-foreground text-[11px] tabular-nums', sublabelClassName)}
          numberOfLines={1}
        >
          {sublabel}
        </Text>
      ) : null}
    </View>
  )
}

/** Compact spending pace, projection, peak day and no-spend count for the month. */
export function PulseCard({ view }: { view: PulseView | null }) {
  return (
    <View className="gap-1">
      <SectionHeader title="Spending pace" />
      <Tile className="gap-3">
        {!view ? (
          <View className="flex-row gap-3">
            <Skeleton className="h-12 flex-1" />
            <Skeleton className="h-12 flex-1" />
            <Skeleton className="h-12 flex-1" />
          </View>
        ) : (
          <>
            <View className="flex-row gap-3">
              <PulseStat
                label="Daily avg"
                value={view.dailyAvgLabel}
                sublabel={
                  view.dailyAvgDelta
                    ? `${view.dailyAvgDelta.direction === 'up' ? '↑' : view.dailyAvgDelta.direction === 'down' ? '↓' : ''} ${view.dailyAvgDelta.label}`
                    : null
                }
                sublabelClassName={
                  view.dailyAvgDelta ? DELTA_CLASS[view.dailyAvgDelta.tone] : undefined
                }
              />

              {view.projectedLabel ? (
                <PulseStat
                  label="Projected"
                  value={view.projectedLabel}
                  valueClassName={view.projectedOverBudget ? 'text-expense' : undefined}
                  sublabel={view.peakDayLabel ? `Peak ${view.peakDayLabel}` : null}
                />
              ) : (
                <PulseStat
                  label="Peak day"
                  value={view.peakDayAmountLabel ?? '—'}
                  sublabel={view.peakDayLabel}
                />
              )}

              <PulseStat label="No-spend" value={view.noSpendLabel} />
            </View>

            {view.projectedOverLabel ? (
              <View className="border-border flex-row items-center gap-2 border-t pt-2.5">
                <Icon name="alert-triangle" size={14} className="text-expense" />
                <Text className="text-expense flex-1 text-xs font-medium">
                  {view.projectedOverLabel}
                </Text>
              </View>
            ) : null}
          </>
        )}
      </Tile>
    </View>
  )
}
