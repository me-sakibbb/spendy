import {
  AnimatedNumber,
  Button,
  cn,
  Icon,
  Skeleton,
  Text,
  USE_NATIVE_DRIVER,
  useReduceMotion,
} from '@spendy/ui'
import { useEffect, useRef } from 'react'
import { Animated, Easing, Pressable, View } from 'react-native'

import { formatBdt } from '../budgets/hooks'
import { HeroShell } from '../home/hero'
import {
  HEADLINE_TITLES,
  type DeltaTone,
  type DeltaView,
  type InsightView,
  type SummaryView,
} from './hooks'

const HERO_DELTA_CLASS: Record<DeltaTone, string> = {
  good: 'text-primary',
  bad: 'text-destructive',
  neutral: 'text-hero-muted',
}

/** Change vs the comparison period, on the midnight hero. */
function HeroDelta({ delta }: { delta: DeltaView }) {
  const tone = HERO_DELTA_CLASS[delta.tone]
  return (
    <View aria-label={delta.a11yLabel} className="flex-row items-center gap-0.5">
      {delta.direction !== 'flat' ? (
        <Icon
          name={delta.direction === 'up' ? 'chevron-up' : 'chevron-down'}
          size={14}
          className={tone}
        />
      ) : null}
      <Text className={cn('text-xs font-semibold tabular-nums', tone)}>{delta.label}</Text>
    </View>
  )
}

function FlowStat({
  icon,
  label,
  value,
  delta,
}: {
  icon: string
  label: string
  value: string
  delta: DeltaView | null
}) {
  return (
    <View className="flex-1 gap-1.5">
      <View className="flex-row items-center gap-1.5">
        <View className="bg-hero-track h-6 w-6 items-center justify-center rounded-full">
          <Icon name={icon} size={13} className="text-hero-muted" />
        </View>
        <Text className="text-hero-muted text-[13px]">{label}</Text>
      </View>
      <View className="flex-row items-baseline gap-2">
        <Text
          className="text-hero-foreground shrink text-[17px] font-semibold tabular-nums tracking-tight"
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {value}
        </Text>
        {delta ? <HeroDelta delta={delta} /> : null}
      </View>
    </View>
  )
}

/** Savings rate as a thin meter. */
function RateMeter({ percent }: { percent: number }) {
  return (
    <View aria-hidden className="bg-hero-track h-1.5 flex-1 overflow-hidden rounded-full">
      <View className="bg-primary h-1.5 rounded-full" style={{ width: `${percent}%` }} />
    </View>
  )
}

/**
 * The month's one-line insight. The rule text shows at once; when the AI text arrives it fades
 * in over it. While the AI writes, the sparkle breathes.
 */
function Insight({ insight, onRefresh }: { insight: InsightView; onRefresh?: () => void }) {
  const reduceMotion = useReduceMotion()
  const fade = useRef(new Animated.Value(1)).current
  const pulse = useRef(new Animated.Value(1)).current

  useEffect(() => {
    if (reduceMotion) return
    fade.setValue(0)
    const animation = Animated.timing(fade, {
      toValue: 1,
      duration: 360,
      easing: Easing.out(Easing.quad),
      useNativeDriver: USE_NATIVE_DRIVER,
    })
    animation.start()
    return () => animation.stop()
  }, [insight.text, fade, reduceMotion])

  useEffect(() => {
    if (!insight.generating || reduceMotion) {
      pulse.setValue(1)
      return
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.35,
          duration: 650,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: USE_NATIVE_DRIVER }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [insight.generating, pulse, reduceMotion])

  const ai = insight.source === 'ai'
  return (
    <View className="flex-row gap-3">
      {/* Classes go on an inner View: Animated.View drops className on web. */}
      <Animated.View style={{ opacity: pulse }}>
        <View
          className={cn(
            'h-8 w-8 items-center justify-center rounded-full',
            ai ? 'bg-primary' : 'bg-hero-track',
          )}
        >
          <Icon
            name={ai ? 'sparkles' : 'lightbulb'}
            size={15}
            className={ai ? 'text-primary-foreground' : 'text-hero-muted'}
          />
        </View>
      </Animated.View>
      <View className="flex-1 gap-1.5">
        <Animated.View style={{ opacity: fade }}>
          <Text className="text-hero-foreground text-[14px] leading-5">{insight.text}</Text>
        </Animated.View>
        <View className="flex-row items-center justify-between gap-2">
          <Text className="text-hero-muted text-[11px] font-semibold uppercase tracking-wider">
            {insight.generating ? 'Spendy AI is reading your month…' : ai ? 'Spendy AI' : 'Insight'}
          </Text>
          {insight.canRefresh && onRefresh ? (
            <Pressable
              role="button"
              aria-label="Refresh AI insight"
              disabled={insight.generating}
              onPress={onRefresh}
              hitSlop={8}
              className={cn(
                'flex-row items-center gap-1 rounded-full px-2 py-0.5',
                insight.generating ? 'opacity-40' : 'active:opacity-70',
              )}
            >
              <Icon name="refresh-cw" size={12} className="text-hero-muted" />
              <Text className="text-hero-muted text-[11px] font-semibold">Refresh</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  )
}

/** Monthly summary (F23): saved this month, income vs spending, change and an insight. */
export function SummaryHero({
  view,
  isError,
  onRetry,
  onLog,
  onRefreshInsight,
}: {
  view: SummaryView | null
  isError: boolean
  onRetry: () => void
  onLog: () => void
  onRefreshInsight?: () => void
}) {
  if (!view) {
    return (
      <HeroShell>
        {isError ? (
          <View className="items-start gap-3">
            <Text className="text-hero-foreground">Couldn’t load your report.</Text>
            <Button size="sm" variant="secondary" onPress={onRetry}>
              <Text>Try again</Text>
            </Button>
          </View>
        ) : (
          <>
            <Skeleton className="bg-hero-track h-4 w-32" />
            <Skeleton className="bg-hero-track h-12 w-52" />
            <Skeleton className="bg-hero-track h-1.5 w-full rounded-full" />
            <View className="flex-row gap-4">
              <Skeleton className="bg-hero-track h-12 flex-1" />
              <Skeleton className="bg-hero-track h-12 flex-1" />
            </View>
            <Skeleton className="bg-hero-track h-10 w-full" />
          </>
        )}
      </HeroShell>
    )
  }

  if (view.isEmpty) {
    return (
      <HeroShell>
        <Text className="text-hero-muted text-sm font-medium">{view.monthName}</Text>
        <Text className="text-hero-foreground text-xl font-semibold tracking-tight">
          {view.progressLabel
            ? `Nothing logged in ${view.monthName} yet. Your report builds itself as you log.`
            : `Nothing was logged in ${view.monthName}.`}
        </Text>
        {view.progressLabel ? (
          <Button onPress={onLog} className="self-start">
            <Icon name="plus" size={18} className="text-primary-foreground" />
            <Text className="ml-1">Log an expense</Text>
          </Button>
        ) : null}
      </HeroShell>
    )
  }

  const overspent = view.headline === 'overspent'
  const title = `${HEADLINE_TITLES[view.headline]} in ${view.monthName}`
  return (
    <HeroShell label={`${title} ${formatBdt(view.amount)}`}>
      <View className="flex-row items-center justify-between gap-3">
        <Text className="text-hero-muted text-sm font-medium">
          {view.progressLabel ? `${title} so far` : title}
        </Text>
        {view.progressLabel ? (
          <View className="bg-hero-track rounded-full px-2.5 py-1">
            <Text className="text-hero-muted text-[11px] font-semibold tabular-nums">
              {view.progressLabel}
            </Text>
          </View>
        ) : null}
      </View>

      <AnimatedNumber
        value={view.amount}
        format={formatBdt}
        className={cn(
          '-mt-2 text-[44px] font-bold tabular-nums leading-tight tracking-tight',
          overspent ? 'text-destructive' : 'text-hero-foreground',
        )}
        adjustsFontSizeToFit
        numberOfLines={1}
      />

      {view.rateLabel ? (
        <View className="-mt-1 gap-2">
          {view.ratePercent !== null ? <RateMeter percent={view.ratePercent} /> : null}
          <View className="flex-row items-center justify-between gap-3">
            <Text
              className={cn(
                'text-sm font-semibold',
                overspent ? 'text-destructive' : 'text-primary',
              )}
            >
              {view.rateLabel}
            </Text>
            {view.comparisonLabel ? (
              <Text className="text-hero-muted text-xs">{view.comparisonLabel}</Text>
            ) : null}
          </View>
        </View>
      ) : null}

      <View className="bg-hero-border h-px" />
      <View className="flex-row gap-4">
        <FlowStat
          icon="arrow-down-left"
          label="Income"
          value={view.incomeLabel}
          delta={view.incomeDelta}
        />
        <FlowStat
          icon="arrow-up-right"
          label="Spending"
          value={view.spendingLabel}
          delta={view.spendingDelta}
        />
      </View>

      <View className="bg-hero-border h-px" />
      <Insight insight={view.insight} onRefresh={onRefreshInsight} />
    </HeroShell>
  )
}
