import { AnimatedNumber, Button, cn, Icon, Skeleton, Text } from '@spendy/ui'
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'

import { formatBdt } from '../budgets/hooks'
import { HIDDEN_AMOUNT, type PaceTone, type SafeToSpendView } from './hooks'

const TITLE = 'Spent today'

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

/** Clean Midnight hero: amount spent today + progress bar of what's left today (F19). */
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
            <Text className="text-hero-foreground">Couldn’t load today’s spending.</Text>
            <Button size="sm" variant="secondary" onPress={onRetry}>
              <Text>Try again</Text>
            </Button>
          </View>
        ) : (
          <>
            <Skeleton className="bg-hero-track h-12 w-44" />
            <View className="gap-2">
              <Skeleton className="bg-hero-track h-2 w-full rounded-full" />
              <Skeleton className="bg-hero-track h-4 w-32" />
            </View>
          </>
        )}
      </HeroShell>
    )
  }

  const spentNode = hidden ? (
    <Text className="text-hero-foreground text-[48px] font-bold leading-tight tracking-tight">
      {HIDDEN_AMOUNT}
    </Text>
  ) : (
    <AnimatedNumber
      value={view.spentToday}
      format={formatBdt}
      className="text-hero-foreground text-[48px] font-bold tabular-nums leading-tight tracking-tight"
      adjustsFontSizeToFit
      numberOfLines={1}
    />
  )

  if (view.state === 'noBudget') {
    return (
      <HeroShell label={hidden ? TITLE : `${TITLE} ${formatBdt(view.spentToday)}`}>
        {header}
        {spentNode}
        <Pressable
          role="link"
          aria-label="Set a monthly budget to see what is left today"
          onPress={onOpenBudgets}
          className="-my-2 min-h-11 flex-row items-center justify-between gap-2 active:opacity-70"
        >
          <Text className="text-primary text-sm font-medium">
            Set a budget to track what’s left today
          </Text>
          <Icon name="chevron-right" size={16} className="text-hero-muted" />
        </Pressable>
      </HeroShell>
    )
  }

  const barPercent = view.withinToday ? view.leftPercent : 100

  return (
    <HeroShell
      label={
        hidden ? TITLE : `${TITLE} ${formatBdt(view.spentToday)}. ${view.leftLabel}`
      }
    >
      {header}
      {spentNode}

      <Pressable
        role="link"
        aria-label={`${view.leftLabel}. Open budgets`}
        onPress={onOpenBudgets}
        className="gap-2 active:opacity-80"
      >
        <View aria-hidden className="bg-hero-track h-2 overflow-hidden rounded-full">
          <View
            className={cn(
              'h-2 rounded-full',
              view.withinToday ? 'bg-primary' : 'bg-destructive',
            )}
            style={{ width: `${barPercent}%` }}
          />
        </View>
        <View className="flex-row items-center justify-between gap-2">
          <Text
            className={cn(
              'text-sm font-medium tabular-nums',
              view.withinToday ? 'text-hero-muted' : 'text-destructive',
            )}
            numberOfLines={1}
          >
            {view.leftLabel}
          </Text>
          <Icon name="chevron-right" size={15} className="text-hero-muted" />
        </View>
      </Pressable>
    </HeroShell>
  )
}
