import { AnimatedNumber, Button, cn, Icon, Skeleton, Text } from '@spendy/ui'
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'

import { formatBdt } from '../budgets/hooks'
import { HIDDEN_AMOUNT, type PaceTone, type SafeToSpendView } from './hooks'

const TITLE = 'Safe to spend today'
const OVER_TITLE = 'Over today’s allowance by'

export const PACE_CLASS: Record<PaceTone, string> = {
  under: 'text-primary',
  on: 'text-hero-foreground',
  over: 'text-destructive',
}

export function HeroShell({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <View aria-label={label} className="bg-hero border-hero-border gap-4 rounded-xl border p-5">
      {children}
    </View>
  )
}

function HeroHeader({
  title,
  hidden,
  onToggleHidden,
}: {
  title: string
  hidden: boolean
  onToggleHidden: () => void
}) {
  return (
    <View className="-my-2 flex-row items-center justify-between">
      <Text className="text-hero-muted text-sm font-medium">{title}</Text>
      <Pressable
        role="switch"
        aria-checked={hidden}
        aria-label="Hide amounts"
        hitSlop={6}
        onPress={onToggleHidden}
        className="-mr-2.5 h-11 w-11 items-center justify-center rounded-md active:opacity-70"
      >
        <Icon name={hidden ? 'eye-off' : 'eye'} size={18} className="text-hero-muted" />
      </Pressable>
    </View>
  )
}

/** Budget used so far, with a tick where an even pace would be by the end of today. */
export function PaceStrip({
  percent,
  elapsedPercent,
  over,
}: {
  percent: number
  elapsedPercent: number
  over: boolean
}) {
  return (
    <View aria-hidden className="h-4 justify-center">
      <View className="bg-hero-track h-2 overflow-hidden rounded-full">
        <View
          className={cn('h-2 rounded-full', over ? 'bg-destructive' : 'bg-primary')}
          style={{ width: `${percent}%` }}
        />
      </View>
      <View
        className="bg-hero-foreground absolute h-4 w-0.5 rounded-full"
        style={{ left: `${Math.min(elapsedPercent, 99)}%` }}
      />
    </View>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-1 gap-0.5">
      <Text className="text-hero-muted text-[13px]">{label}</Text>
      <Text
        className="text-hero-foreground text-[15px] font-semibold tabular-nums"
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  )
}

/** Midnight hero: what can I still spend today? (F19), with month pace. */
export function SafeToSpendHero({
  view,
  isError,
  hidden,
  onToggleHidden,
  onRetry,
  onOpenBudgets,
}: {
  view: SafeToSpendView | null
  isError: boolean
  hidden: boolean
  onToggleHidden: () => void
  onRetry: () => void
  onOpenBudgets: () => void
}) {
  const header = <HeroHeader title={TITLE} hidden={hidden} onToggleHidden={onToggleHidden} />

  if (!view) {
    return (
      <HeroShell>
        {header}
        {isError ? (
          <View className="items-start gap-3">
            <Text className="text-hero-foreground">Couldn’t load your budget.</Text>
            <Button size="sm" variant="secondary" onPress={onRetry}>
              <Text>Try again</Text>
            </Button>
          </View>
        ) : (
          <>
            <Skeleton className="bg-hero-track h-12 w-48" />
            <Skeleton className="bg-hero-track h-2 w-full rounded-full" />
            <View className="flex-row gap-4">
              <Skeleton className="bg-hero-track h-9 flex-1" />
              <Skeleton className="bg-hero-track h-9 flex-1" />
            </View>
          </>
        )}
      </HeroShell>
    )
  }

  if (view.state === 'noBudget') {
    return (
      <HeroShell>
        {header}
        <Text className="text-hero-foreground text-xl font-semibold tracking-tight">
          Set a monthly budget and Spendy works out what you can spend each day.
        </Text>
        <Button onPress={onOpenBudgets} className="self-start">
          <Text>Set a budget</Text>
        </Button>
      </HeroShell>
    )
  }

  const title = view.withinToday ? TITLE : OVER_TITLE
  return (
    <HeroShell label={hidden ? title : `${title} ${formatBdt(view.amount)}`}>
      <HeroHeader title={title} hidden={hidden} onToggleHidden={onToggleHidden} />
      {hidden ? (
        <Text className="text-hero-foreground text-[48px] font-bold leading-tight tracking-tight">
          {HIDDEN_AMOUNT}
        </Text>
      ) : (
        <AnimatedNumber
          value={view.amount}
          format={formatBdt}
          className={cn(
            'text-[48px] font-bold tabular-nums leading-tight tracking-tight',
            view.withinToday ? 'text-hero-foreground' : 'text-destructive',
          )}
          adjustsFontSizeToFit
          numberOfLines={1}
        />
      )}

      <View className="gap-2">
        <PaceStrip
          percent={view.percent}
          elapsedPercent={view.elapsedPercent}
          over={view.overMonth}
        />
        <Pressable
          role="link"
          aria-label={`${view.paceLabel}. ${view.monthLabel}. Open budgets`}
          onPress={onOpenBudgets}
          className="-my-2 min-h-11 flex-row items-center justify-between gap-3 active:opacity-70"
        >
          <Text className={cn('text-sm font-semibold', PACE_CLASS[view.paceTone])}>
            {view.paceLabel}
          </Text>
          <View className="shrink flex-row items-center gap-0.5">
            <Text className="text-hero-muted shrink text-sm tabular-nums" numberOfLines={1}>
              {view.monthLabel}
            </Text>
            <Icon name="chevron-right" size={16} className="text-hero-muted" />
          </View>
        </Pressable>
      </View>

      <View className="bg-hero-border h-px" />
      <View className="flex-row gap-4">
        <Stat label="Spent today" value={view.spentTodayLabel} />
        <Stat
          label="Tomorrow"
          value={view.tomorrowLabel ? `${view.tomorrowLabel} a day` : 'Month ends today'}
        />
      </View>
    </HeroShell>
  )
}
