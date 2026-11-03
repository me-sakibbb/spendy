import { Button, cn, Text } from '@spendy/ui'
import type { ReactNode } from 'react'
import { ActivityIndicator, View } from 'react-native'

import { BudgetBar } from '../budgets/components'
import type { SafeToSpendView } from './hooks'

const TITLE = 'Safe to spend today'
const OVER_TITLE = 'Over today’s allowance by'

function HeroCard({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <View aria-label={label} className="bg-hero border-hero-border gap-3 rounded-xl border p-5">
      {children}
    </View>
  )
}

/** Midnight hero card: what can I still spend today? (F19) */
export function SafeToSpendCard({
  view,
  isError,
  onRetry,
  onSetBudget,
}: {
  view: SafeToSpendView | null
  isError: boolean
  onRetry: () => void
  onSetBudget: () => void
}) {
  if (!view) {
    return (
      <HeroCard>
        <Text className="text-hero-muted text-sm font-medium">{TITLE}</Text>
        {isError ? (
          <View className="items-start gap-3">
            <Text className="text-hero-foreground">Couldn’t load your budget.</Text>
            <Button size="sm" variant="secondary" onPress={onRetry}>
              <Text>Try again</Text>
            </Button>
          </View>
        ) : (
          <ActivityIndicator className="text-primary self-start" />
        )}
      </HeroCard>
    )
  }

  if (view.state === 'noBudget') {
    return (
      <HeroCard>
        <Text className="text-hero-muted text-sm font-medium">{TITLE}</Text>
        <Text className="text-hero-foreground text-lg font-semibold">
          Set a budget to see what you can spend each day.
        </Text>
        <Button onPress={onSetBudget} className="self-start">
          <Text>Set a budget</Text>
        </Button>
      </HeroCard>
    )
  }

  const title = view.withinToday ? TITLE : OVER_TITLE
  return (
    <HeroCard label={`${title} ${view.amountLabel}`}>
      <Text className="text-hero-muted text-sm font-medium">{title}</Text>
      <Text
        className={cn(
          'text-[44px] font-bold tabular-nums leading-tight tracking-tight',
          view.withinToday ? 'text-hero-foreground' : 'text-destructive',
        )}
        adjustsFontSizeToFit
        numberOfLines={1}
      >
        {view.amountLabel}
      </Text>
      <BudgetBar
        percent={view.percent}
        level={view.overMonth ? 'limit' : 'ok'}
        trackClassName="bg-hero-track"
      />
      <Text className="text-hero-muted text-sm tabular-nums">{view.monthLabel}</Text>
      <View className="flex-row flex-wrap justify-between gap-x-3 gap-y-1">
        <Text className="text-hero-muted text-sm tabular-nums">{view.spentTodayLabel}</Text>
        {view.tomorrowLabel ? (
          <Text className="text-hero-muted text-sm tabular-nums">{view.tomorrowLabel}</Text>
        ) : null}
      </View>
    </HeroCard>
  )
}
