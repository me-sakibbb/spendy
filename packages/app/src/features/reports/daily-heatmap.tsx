import type { DayKey } from '@spendy/core'
import { cn, Skeleton, Text } from '@spendy/ui'
import { Pressable, View } from 'react-native'

import { SectionHeader, Tile } from '../home/components'
import type { HeatmapCellView, HeatmapView } from './hooks'

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const

function chunkWeeks(leadingBlanks: number, cells: HeatmapCellView[]) {
  const slots: (HeatmapCellView | null)[] = [
    ...Array.from({ length: leadingBlanks }, () => null),
    ...cells,
  ]
  while (slots.length % 7 !== 0) slots.push(null)
  const weeks: (HeatmapCellView | null)[][] = []
  for (let i = 0; i < slots.length; i += 7) {
    weeks.push(slots.slice(i, i + 7))
  }
  return weeks
}

/** Daily spending calendar heatmap (F40) with tap-to-inspect day details. */
export function DailyHeatmap({
  view,
  onSelectDay,
}: {
  view: HeatmapView | null
  onSelectDay: (day: DayKey) => void
}) {
  if (view?.isEmpty) return null

  const weeks = view ? chunkWeeks(view.leadingBlanks, view.cells) : []

  return (
    <View className="gap-1">
      <SectionHeader title="Spending calendar" />
      <Tile className="gap-3.5">
        {!view ? (
          <Skeleton className="h-44 w-full" />
        ) : (
          <>
            <View className="flex-row gap-1.5">
              {WEEKDAYS.map((w, i) => (
                <View key={`${w}-${i}`} className="flex-1 items-center">
                  <Text className="text-muted-foreground text-[11px] font-semibold">{w}</Text>
                </View>
              ))}
            </View>

            <View className="gap-1.5">
              {weeks.map((week, wIdx) => (
                <View key={wIdx} className="flex-row gap-1.5">
                  {week.map((cell, cIdx) =>
                    cell ? (
                      <Pressable
                        key={cell.day}
                        role="button"
                        aria-label={cell.a11yLabel}
                        aria-selected={cell.selected}
                        disabled={cell.isFuture}
                        onPress={() => onSelectDay(cell.day)}
                        style={cell.color ? { backgroundColor: cell.color } : undefined}
                        className={cn(
                          'h-9 flex-1 items-center justify-center rounded-md',
                          !cell.color && 'bg-secondary',
                          cell.isFuture && 'opacity-30',
                        )}
                      >
                        <Text
                          className={cn(
                            'text-[11px] font-semibold tabular-nums',
                            cell.strongFill
                              ? 'text-white'
                              : cell.color
                                ? 'text-foreground'
                                : 'text-muted-foreground',
                            cell.selected && !cell.color && 'text-foreground',
                          )}
                        >
                          {cell.dayNumber}
                        </Text>
                        {cell.selected ? (
                          <View
                            className={cn(
                              'mt-0.5 h-1 w-1 rounded-full',
                              cell.strongFill ? 'bg-white' : 'bg-foreground/70',
                            )}
                          />
                        ) : null}
                      </Pressable>
                    ) : (
                      <View key={`blank-${wIdx}-${cIdx}`} className="h-9 flex-1" />
                    ),
                  )}
                </View>
              ))}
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

            {view.peakWeekdayLabel || view.highestDayLabel ? (
              <View className="border-border flex-row flex-wrap items-center justify-between gap-2 border-t pt-2.5">
                {view.peakWeekdayLabel ? (
                  <Text className="text-muted-foreground text-xs tabular-nums">
                    {view.peakWeekdayLabel}
                  </Text>
                ) : null}
                {view.highestDayLabel ? (
                  <Text className="text-muted-foreground text-xs tabular-nums">
                    {view.highestDayLabel}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </>
        )}
      </Tile>
    </View>
  )
}
