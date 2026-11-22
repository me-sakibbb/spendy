import { cn, Skeleton, Text, USE_NATIVE_DRIVER, useReduceMotion } from '@spendy/ui'
import { useEffect, useRef } from 'react'
import { Animated, Easing, View } from 'react-native'

import { SectionHeader, Tile } from './components'
import type { RhythmBar, SpendRhythmView } from './hooks'

const CHART_HEIGHT = 112
const DASHES = 28
/** Bars of zero still show a sliver so the week reads as seven days. */
const MIN_BAR = 4

function Bar({ bar, index }: { bar: RhythmBar; index: number }) {
  const reduceMotion = useReduceMotion()
  const grow = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current

  useEffect(() => {
    if (reduceMotion) {
      grow.setValue(1)
      return
    }
    const animation = Animated.timing(grow, {
      toValue: 1,
      duration: 420,
      delay: index * 40,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: USE_NATIVE_DRIVER,
    })
    animation.start()
    return () => animation.stop()
  }, [grow, index, reduceMotion])

  const height = Math.max(MIN_BAR, (bar.heightPercent / 100) * CHART_HEIGHT)
  return (
    <View aria-label={bar.a11yLabel} className="flex-1 items-center justify-end">
      <Animated.View
        className={cn(
          'w-full max-w-7 rounded-b-sm rounded-t-md',
          bar.over ? 'bg-destructive' : bar.isToday ? 'bg-primary' : 'bg-foreground/15',
        )}
        style={{ height, transform: [{ scaleY: grow }], transformOrigin: 'bottom' }}
      />
    </View>
  )
}

/** Dashed line at the daily allowance (drawn as dots: dashed borders are unreliable on Android). */
function AllowanceLine({ percent }: { percent: number }) {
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

/** The last 7 days of spending against today's allowance. */
export function SpendRhythm({
  view,
  onPress,
}: {
  view: SpendRhythmView | null
  onPress: () => void
}) {
  return (
    <View className="gap-1">
      <SectionHeader title="Last 7 days" actionLabel="Activity" onAction={onPress} />
      <Tile onPress={onPress} label="Last 7 days of spending. Open activity" className="gap-4">
        {view === null ? (
          <>
            <Skeleton className="h-7 w-28" />
            <Skeleton className="h-28 w-full" />
          </>
        ) : (
          <>
            <View className="flex-row items-end justify-between gap-3">
              <View className="gap-0.5">
                <Text className="text-2xl font-bold tabular-nums tracking-tight">
                  {view.totalLabel}
                </Text>
                {view.averageLabel ? (
                  <Text className="text-muted-foreground text-[13px] tabular-nums">
                    {view.averageLabel}
                  </Text>
                ) : null}
              </View>
              {view.allowanceLabel ? (
                <View className="flex-row items-center gap-1.5">
                  <View className="flex-row gap-0.5">
                    <View className="bg-muted-foreground/50 h-px w-1.5" />
                    <View className="bg-muted-foreground/50 h-px w-1.5" />
                  </View>
                  <Text className="text-muted-foreground text-[13px] tabular-nums">
                    {view.allowanceLabel}
                  </Text>
                </View>
              ) : null}
            </View>
            <View className="gap-2">
              <View className="flex-row gap-2" style={{ height: CHART_HEIGHT }}>
                {view.bars.map((bar, i) => (
                  <Bar key={bar.day} bar={bar} index={i} />
                ))}
                {view.allowancePercent !== null ? (
                  <AllowanceLine percent={view.allowancePercent} />
                ) : null}
              </View>
              <View aria-hidden className="flex-row gap-2">
                {view.bars.map((bar) => (
                  <Text
                    key={bar.day}
                    className={cn(
                      'flex-1 text-center text-[11px] font-semibold',
                      bar.isToday ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {bar.label}
                  </Text>
                ))}
              </View>
            </View>
          </>
        )}
      </Tile>
    </View>
  )
}
