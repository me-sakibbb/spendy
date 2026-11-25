import { AccountMark, cn, Icon, PressableScale, Skeleton, Text } from '@spendy/ui'
import { Pressable, View } from 'react-native'

import { SectionHeader } from './components'
import type { ReminderItem } from './hooks'

function ReminderRow({
  item,
  onPress,
  onQuickConfirm,
}: {
  item: ReminderItem
  onPress: () => void
  onQuickConfirm?: () => void
}) {
  const isOverdue = item.dueState === 'overdue'
  const isDueToday = item.dueState === 'due_today'
  const isPositive =
    item.kind === 'loan'
      ? item.direction === 'lent'
      : item.kind === 'receivable'
        ? true
        : item.kind === 'disbursement'
          ? false
          : item.entryKind === 'income'

  return (
    <PressableScale
      role="button"
      aria-label={`${item.title}, ${item.dueLabel}, ${item.amountLabel}`}
      onPress={onPress}
    >
      <View className="bg-card border-border flex-row items-center gap-3 rounded-lg border px-4 py-3">
        {item.kind === 'recurring' ? (
          <AccountMark icon={item.icon} color={item.color} />
        ) : (
          <View
            className={cn(
              'h-10 w-10 items-center justify-center rounded-md',
              isOverdue ? 'bg-destructive/10' : 'bg-secondary',
            )}
          >
            <Icon
              name={isPositive ? 'arrow-down-left' : 'arrow-up-right'}
              size={18}
              className={
                isOverdue ? 'text-destructive' : isPositive ? 'text-income' : 'text-expense'
              }
            />
          </View>
        )}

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
                  ? 'text-link font-medium'
                  : 'text-muted-foreground',
            )}
            numberOfLines={1}
          >
            {item.subtitle}
          </Text>
        </View>

        {item.kind === 'recurring' && item.needsAction && onQuickConfirm ? (
          <Pressable
            role="button"
            aria-label={`Confirm ${item.title}`}
            onPress={(e) => {
              e.stopPropagation?.()
              onQuickConfirm()
            }}
            className="bg-primary h-8 flex-row items-center gap-1 rounded-full px-3 active:opacity-80"
          >
            <Icon name="check" size={13} className="text-primary-foreground" />
            <Text className="text-primary-foreground text-xs font-semibold tabular-nums">
              {item.amountLabel}
            </Text>
          </Pressable>
        ) : (
          <View className="flex-row items-center gap-1">
            <Text
              className={cn(
                'text-[15px] font-semibold tabular-nums',
                isPositive ? 'text-income' : 'text-expense',
              )}
            >
              {item.amountLabel}
            </Text>
            <Icon name="chevron-right" size={16} className="text-muted-foreground -mr-1" />
          </View>
        )}
      </View>
    </PressableScale>
  )
}

/**
 * Upcoming and overdue reminders: recurring bills (F10) and loan collection/pay dates (F29).
 * Always visible right below Quick Log so nothing due is missed.
 */
export function RemindersSection({
  items,
  isPending,
  onOpenItem,
  onQuickConfirm,
  onSeeAll,
}: {
  items: ReminderItem[]
  isPending: boolean
  onOpenItem: (item: ReminderItem) => void
  onQuickConfirm: (item: Extract<ReminderItem, { kind: 'recurring' }>) => void
  onSeeAll: () => void
}) {
  return (
    <View className="gap-1">
      <SectionHeader title="Reminders" actionLabel="Recurring" onAction={onSeeAll} />
      {isPending ? (
        <View className="gap-2.5">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-lg" />
          ))}
        </View>
      ) : items.length === 0 ? (
        <PressableScale
          role="button"
          aria-label="No upcoming reminders. Open recurring bills"
          onPress={onSeeAll}
        >
          <View className="bg-card border-border flex-row items-center gap-3 rounded-lg border px-4 py-3.5">
            <View className="bg-secondary h-10 w-10 items-center justify-center rounded-md">
              <Icon name="calendar-clock" size={18} className="text-muted-foreground" />
            </View>
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="text-[15px] font-medium">All caught up</Text>
              <Text className="text-muted-foreground text-[13px]" numberOfLines={1}>
                Due bills, subscriptions and loan dates appear here.
              </Text>
            </View>
            <Icon name="chevron-right" size={16} className="text-muted-foreground -mr-1" />
          </View>
        </PressableScale>
      ) : (
        <View className="gap-2.5">
          {items.map((item) => (
            <ReminderRow
              key={`${item.kind}:${item.id}`}
              item={item}
              onPress={() => onOpenItem(item)}
              onQuickConfirm={item.kind === 'recurring' ? () => onQuickConfirm(item) : undefined}
            />
          ))}
        </View>
      )}
    </View>
  )
}
