import { AccountMark, cn, Icon, PressableScale, Text } from '@spendy/ui'
import { View } from 'react-native'

import { BudgetBar } from '../budgets/components'
import { SectionHeader } from './components'
import type { WatchItem } from './hooks'

function WatchRow({ item, onPress }: { item: WatchItem; onPress: () => void }) {
  return (
    <PressableScale
      role="button"
      aria-label={`${item.title}: ${item.subtitle}${item.valueLabel ? `, ${item.valueLabel}` : ''}`}
      onPress={onPress}
    >
      <View className="bg-card border-border gap-3 rounded-lg border px-4 py-3">
        <View className="flex-row items-center gap-3">
          <AccountMark icon={item.icon} color={item.color || undefined} />
          <View className="flex-1 gap-0.5">
            <Text className="font-medium" numberOfLines={1}>
              {item.title}
            </Text>
            <Text className="text-muted-foreground text-sm tabular-nums" numberOfLines={1}>
              {item.subtitle}
            </Text>
          </View>
          {item.valueLabel ? (
            <Text
              className={cn(
                'text-sm font-semibold tabular-nums',
                item.over ? 'text-destructive' : item.progress ? 'text-foreground' : 'text-link',
              )}
            >
              {item.valueLabel}
            </Text>
          ) : null}
          <Icon name="chevron-right" size={18} className="text-muted-foreground -mr-1" />
        </View>
        {item.progress ? (
          <BudgetBar percent={item.progress.percent} level={item.progress.level} />
        ) : null}
      </View>
    </PressableScale>
  )
}

/** Budgets close to or over their limit, and rollover choices waiting (F20, F21). Hidden when empty. */
export function Watchlist({
  items,
  onOpenBudgets,
}: {
  items: WatchItem[] | null
  onOpenBudgets: () => void
}) {
  if (!items || items.length === 0) return null
  return (
    <View className="gap-1">
      <SectionHeader title="Needs attention" actionLabel="Budgets" onAction={onOpenBudgets} />
      <View className="gap-2.5">
        {items.map((item) => (
          <WatchRow key={item.key} item={item} onPress={onOpenBudgets} />
        ))}
      </View>
    </View>
  )
}
