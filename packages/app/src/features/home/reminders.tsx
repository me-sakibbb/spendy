import { cn, Icon, PressableScale, Skeleton, Text } from '@spendy/ui'
import { View } from 'react-native'

import { SectionHeader } from './components'
import type { ReminderItem } from './hooks'

function ReminderRow({ item, onPress }: { item: ReminderItem; onPress: () => void }) {
  const isCollect = item.direction === 'lent'
  const isOverdue = item.dueState === 'overdue'
  const isDueToday = item.dueState === 'due_today'

  return (
    <PressableScale
      role="button"
      aria-label={`${item.title}, ${item.dueLabel}, ${item.amountLabel}`}
      onPress={onPress}
    >
      <View className="bg-card border-border flex-row items-center gap-3 rounded-lg border px-4 py-3">
        <View
          className={cn(
            'h-10 w-10 items-center justify-center rounded-md',
            isOverdue ? 'bg-destructive/10' : 'bg-secondary',
          )}
        >
          <Icon
            name={isCollect ? 'arrow-down-left' : 'arrow-up-right'}
            size={18}
            className={
              isOverdue
                ? 'text-destructive'
                : isCollect
                  ? 'text-income'
                  : 'text-expense'
            }
          />
        </View>

        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-[15px] font-medium" numberOfLines={1}>
            {item.title}
          </Text>
          <Text
            className={cn(
              'text-[13px]',
              isOverdue
                ? 'text-destructive font-medium'
                : isDueToday
                  ? 'text-foreground font-medium'
                  : 'text-muted-foreground',
            )}
            numberOfLines={1}
          >
            {item.subtitle}
          </Text>
        </View>

        <View className="flex-row items-center gap-1">
          <Text
            className={cn(
              'text-[15px] font-semibold tabular-nums',
              isCollect ? 'text-income' : 'text-expense',
            )}
          >
            {item.amountLabel}
          </Text>
          <Icon name="chevron-right" size={16} className="text-muted-foreground -mr-1" />
        </View>
      </View>
    </PressableScale>
  )
}

/**
 * Upcoming and overdue reminders: loan collection/pay dates (F29), and future bills (F10).
 * Always visible right below Quick Log so nothing due is missed.
 */
export function RemindersSection({
  items,
  isPending,
  onOpenItem,
  onSeeAll,
}: {
  items: ReminderItem[]
  isPending: boolean
  onOpenItem: (id: string) => void
  onSeeAll: () => void
}) {
  return (
    <View className="gap-1">
      <SectionHeader title="Reminders" actionLabel="See all" onAction={onSeeAll} />
      {isPending ? (
        <View className="gap-2.5">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-lg" />
          ))}
        </View>
      ) : items.length === 0 ? (
        <PressableScale
          role="button"
          aria-label="No upcoming reminders. Open loans"
          onPress={onSeeAll}
        >
          <View className="bg-card border-border flex-row items-center gap-3 rounded-lg border px-4 py-3.5">
            <View className="bg-secondary h-10 w-10 items-center justify-center rounded-md">
              <Icon name="calendar-clock" size={18} className="text-muted-foreground" />
            </View>
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="text-[15px] font-medium">All caught up</Text>
              <Text className="text-muted-foreground text-[13px]" numberOfLines={1}>
                Due payments, bills and loan dates appear here.
              </Text>
            </View>
            <Icon name="chevron-right" size={16} className="text-muted-foreground -mr-1" />
          </View>
        </PressableScale>
      ) : (
        <View className="gap-2.5">
          {items.map((item) => (
            <ReminderRow key={item.id} item={item} onPress={() => onOpenItem(item.id)} />
          ))}
        </View>
      )}
    </View>
  )
}

