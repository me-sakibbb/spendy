import { AccountMark, cn, Icon, PressableScale, Skeleton, Text } from '@spendy/ui'
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import {
  Pressable,
  ScrollView,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'

import { SectionHeader } from './components'
import type { ReminderItem } from './hooks'

const CARD_GAP = 10
const PEEK = 24
const MAX_DOTS = 10
const AUTO_ADVANCE_MS = 5000

export function ReminderRow({
  item,
  onPress,
  onQuickConfirm,
  onLowBalanceAction,
}: {
  item: ReminderItem
  onPress: () => void
  onQuickConfirm?: () => void
  onLowBalanceAction?: () => void
}) {
  const isAlert = item.kind === 'low_balance'
  const isOverdue = item.dueState === 'overdue'
  const isDueToday = item.dueState === 'due_today'
  const isPositive =
    item.kind === 'loan'
      ? item.direction === 'lent'
      : item.kind === 'receivable'
        ? true
        : item.kind === 'disbursement' || item.kind === 'low_balance'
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
        ) : isAlert ? (
          <View className="h-10 w-10 items-center justify-center rounded-md bg-amber-500/15">
            <Icon name="alert-circle" size={18} color="#F59E0B" />
          </View>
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
              isAlert
                ? 'font-medium text-amber-600 dark:text-amber-400'
                : isOverdue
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

        {isAlert && onLowBalanceAction ? (
          <Pressable
            role="button"
            aria-label={item.actionAccessibilityLabel}
            onPress={(e) => {
              e.stopPropagation?.()
              onLowBalanceAction()
            }}
            className="bg-primary h-8 flex-row items-center gap-1 rounded-full px-3 active:opacity-80"
          >
            <Icon name="arrow-left-right" size={13} className="text-primary-foreground" />
            <Text className="text-primary-foreground text-xs font-semibold">
              {item.actionLabel}
            </Text>
          </Pressable>
        ) : item.kind === 'recurring' && item.needsAction && onQuickConfirm ? (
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
 * Upcoming and overdue reminders: recurring bills (F10), loan collection/pay dates (F29),
 * and receivables/disbursements. Single-row snapping carousel on Home.
 */
export function RemindersSection({
  items,
  isPending,
  onOpenItem,
  onQuickConfirm,
  onLowBalanceAction,
  onSeeAll,
}: {
  items: ReminderItem[]
  isPending: boolean
  onOpenItem: (item: ReminderItem) => void
  onQuickConfirm: (item: Extract<ReminderItem, { kind: 'recurring' }>) => void
  onLowBalanceAction?: (item: Extract<ReminderItem, { kind: 'low_balance' }>) => void
  onSeeAll: () => void
}) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null)
  const [containerWidth, setContainerWidth] = useState(0)
  const [activeIndex, setActiveIndex] = useState(0)
  const [isDragging, setIsDragging] = useState(false)

  const cardWidth = containerWidth > 0 ? Math.max(0, containerWidth - PEEK) : 0
  const stride = cardWidth + CARD_GAP
  const safeIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0

  useEffect(() => {
    if (items.length <= 1 || stride <= 0 || isDragging) return
    const timer = setTimeout(() => {
      const next = (safeIndex + 1) % items.length
      setActiveIndex(next)
      scrollRef.current?.scrollTo({ x: next * stride, animated: true })
    }, AUTO_ADVANCE_MS)
    return () => clearTimeout(timer)
  }, [items.length, stride, isDragging, safeIndex])

  function handleScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    if (stride <= 0 || items.length <= 1) return
    const next = Math.round(e.nativeEvent.contentOffset.x / stride)
    const clamped = Math.max(0, Math.min(items.length - 1, next))
    if (clamped !== activeIndex) setActiveIndex(clamped)
  }

  function scrollToIndex(index: number) {
    setActiveIndex(index)
    if (stride > 0) {
      scrollRef.current?.scrollTo({ x: index * stride, animated: true })
    }
  }

  return (
    <View className="gap-1">
      <SectionHeader title="Reminders" actionLabel="See all" onAction={onSeeAll} />
      {isPending ? (
        <Skeleton className="h-16 w-full rounded-lg" />
      ) : items.length === 0 ? (
        <PressableScale
          role="button"
          aria-label="No upcoming reminders. View all reminders"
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
      ) : items.length === 1 ? (
        (() => {
          const first = items[0]!
          return (
            <ReminderRow
              item={first}
              onPress={() => onOpenItem(first)}
              onQuickConfirm={first.kind === 'recurring' ? () => onQuickConfirm(first) : undefined}
              onLowBalanceAction={
                first.kind === 'low_balance' && onLowBalanceAction
                  ? () => onLowBalanceAction(first)
                  : undefined
              }
            />
          )
        })()
      ) : (
        <View
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width
            if (w > 0 && w !== containerWidth) setContainerWidth(w)
          }}
        >
          <ScrollView
            ref={scrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            decelerationRate="fast"
            snapToInterval={stride > 0 ? stride : undefined}
            snapToAlignment="start"
            disableIntervalMomentum
            scrollEventThrottle={16}
            onScroll={handleScroll}
            onScrollBeginDrag={() => setIsDragging(true)}
            onScrollEndDrag={() => setIsDragging(false)}
            onMomentumScrollEnd={() => setIsDragging(false)}
            contentContainerStyle={{ gap: CARD_GAP }}
          >
            {items.map((item) => (
              <View
                key={`${item.kind}:${item.id}`}
                style={cardWidth > 0 ? { width: cardWidth } : undefined}
              >
                <ReminderRow
                  item={item}
                  onPress={() => onOpenItem(item)}
                  onQuickConfirm={
                    item.kind === 'recurring' ? () => onQuickConfirm(item) : undefined
                  }
                  onLowBalanceAction={
                    item.kind === 'low_balance' && onLowBalanceAction
                      ? () => onLowBalanceAction(item)
                      : undefined
                  }
                />
              </View>
            ))}
          </ScrollView>

          <View className="mt-2.5 flex-row items-center justify-center gap-1.5">
            {items.length <= MAX_DOTS ? (
              items.map((item, i) => {
                const active = i === safeIndex
                return (
                  <Pressable
                    key={`${item.kind}:${item.id}`}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Reminder ${i + 1} of ${items.length}`}
                    onPress={() => scrollToIndex(i)}
                    className={cn(
                      'h-1.5 rounded-full',
                      active ? 'bg-primary w-4' : 'bg-muted-foreground/30 w-1.5',
                    )}
                  />
                )
              })
            ) : (
              <Text className="text-muted-foreground text-xs tabular-nums">
                {safeIndex + 1} / {items.length}
              </Text>
            )}
          </View>
        </View>
      )}
    </View>
  )
}
