import { AccountMark, Icon, Text } from '@spendy/ui'
import { useEffect, useMemo, useRef, useState } from 'react'
import { PanResponder, Platform, Pressable, ScrollView, View } from 'react-native'

import { useHaptics } from '../../provider/services'
import { SectionHeader } from './components'
import type { HomeAccountBalance, LowBalanceAlertView } from './hooks'

const CARD_WIDTH = 152
const CARD_GAP = 10
const CARD_STRIDE = CARD_WIDTH + CARD_GAP

type DragState = {
  fromIndex: number
  targetIndex: number
  dx: number
}

type HomeBalancesProps = {
  accounts: HomeAccountBalance[] | null
  lowBalanceAlerts: LowBalanceAlertView[]
  onOpenAccount: (id: string) => void
  onTransfer: (fromAccountId: string | undefined, toAccountId: string) => void
  onOpenMoney: () => void
  onReorder: (fromIndex: number, toIndex: number) => void
}

/**
 * Low balance alert banners + horizontal strip of pinned account balances, shown above Quick Log
 * on Home. Supports drag-to-reorder: drag horizontally on web, or long-press and drag on mobile.
 */
export function HomeBalances({
  accounts,
  lowBalanceAlerts,
  onOpenAccount,
  onTransfer,
  onOpenMoney,
  onReorder,
}: HomeBalancesProps) {
  const haptics = useHaptics()
  const [drag, setDrag] = useState<DragState | null>(null)

  const dragRef = useRef<DragState | null>(null)
  const panActiveRef = useRef(false)
  const pressedIndexRef = useRef<number | null>(null)
  const justDraggedRef = useRef(false)
  const countRef = useRef(0)
  const onReorderRef = useRef(onReorder)
  const hapticsRef = useRef(haptics)

  const count = accounts?.length ?? 0

  useEffect(() => {
    countRef.current = count
    onReorderRef.current = onReorder
    hapticsRef.current = haptics
  }, [count, onReorder, haptics])

  function updateDrag(next: DragState | null) {
    dragRef.current = next
    setDrag(next)
  }

  function finishDrag() {
    const current = dragRef.current
    if (current) {
      justDraggedRef.current = true
      setTimeout(() => {
        justDraggedRef.current = false
      }, 180)
      if (current.fromIndex !== current.targetIndex) {
        onReorderRef.current(current.fromIndex, current.targetIndex)
        hapticsRef.current.success()
      }
    }
    panActiveRef.current = false
    pressedIndexRef.current = null
    updateDrag(null)
  }

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gesture) => {
          if (countRef.current < 2) return false
          // Mobile: long-press arms drag mode so normal horizontal swipes still scroll.
          if (dragRef.current !== null) return true
          // Web: dragging horizontally past 8px immediately starts reordering the pressed card.
          if (
            Platform.OS === 'web' &&
            pressedIndexRef.current !== null &&
            Math.abs(gesture.dx) > 8 &&
            Math.abs(gesture.dx) > Math.abs(gesture.dy)
          ) {
            const idx = pressedIndexRef.current
            updateDrag({ fromIndex: idx, targetIndex: idx, dx: gesture.dx })
            return true
          }
          return false
        },
        onPanResponderGrant: () => {
          panActiveRef.current = true
        },
        onPanResponderMove: (_evt, gesture) => {
          const current = dragRef.current
          if (!current) return
          const maxIdx = Math.max(0, countRef.current - 1)
          const offset = Math.round(gesture.dx / CARD_STRIDE)
          const targetIndex = Math.max(0, Math.min(maxIdx, current.fromIndex + offset))
          if (targetIndex !== current.targetIndex) {
            hapticsRef.current.tap()
          }
          updateDrag({
            fromIndex: current.fromIndex,
            targetIndex,
            dx: gesture.dx,
          })
        },
        onPanResponderRelease: () => finishDrag(),
        onPanResponderTerminate: () => finishDrag(),
        onPanResponderTerminationRequest: () => false,
      }),
    [],
  )

  const hasAccounts = Boolean(accounts && accounts.length > 0)
  if (lowBalanceAlerts.length === 0 && !hasAccounts) return null

  return (
    <View className="gap-3">
      {lowBalanceAlerts.length > 0 ? (
        <View className="gap-2">
          {lowBalanceAlerts.map((alert) => (
            <View
              key={alert.accountId}
              className="gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5"
            >
              <Pressable
                onPress={() => onOpenAccount(alert.accountId)}
                accessibilityRole="button"
                accessibilityLabel={`${alert.title}. ${alert.subtitle}`}
                className="flex-row items-center gap-3 active:opacity-80"
              >
                <View className="h-9 w-9 items-center justify-center rounded-lg bg-amber-500/20">
                  <Icon name="alert-circle" size={18} color="#F59E0B" />
                </View>
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="text-sm font-semibold text-amber-600 dark:text-amber-400">
                    {alert.title}
                  </Text>
                  <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                    {alert.subtitle}
                  </Text>
                </View>
                <Icon name="chevron-right" size={16} className="text-muted-foreground" />
              </Pressable>
              <Pressable
                onPress={() => onTransfer(alert.action.fromAccountId, alert.action.toAccountId)}
                accessibilityRole="button"
                accessibilityLabel={alert.action.label}
                className="flex-row items-center justify-center gap-1.5 rounded-lg bg-amber-500/20 px-3 py-2 active:opacity-75"
              >
                <Icon name="arrow-left-right" size={14} color="#F59E0B" />
                <Text className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                  {alert.action.label}
                </Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      {hasAccounts && accounts ? (
        <View className="gap-1">
          <SectionHeader
            title={drag ? 'Drag to reorder' : 'Balances'}
            actionLabel="Accounts"
            onAction={onOpenMoney}
          />
          <View {...panResponder.panHandlers}>
            <ScrollView
              horizontal
              scrollEnabled={drag === null}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{
                flexDirection: 'row',
                gap: CARD_GAP,
                paddingVertical: 2,
                paddingRight: 4,
              }}
            >
              {accounts.map((account, index) => {
                const isDragged = drag?.fromIndex === index
                let translateX = 0
                if (drag) {
                  if (isDragged) {
                    translateX = drag.dx
                  } else if (
                    drag.fromIndex < drag.targetIndex &&
                    index > drag.fromIndex &&
                    index <= drag.targetIndex
                  ) {
                    translateX = -CARD_STRIDE
                  } else if (
                    drag.fromIndex > drag.targetIndex &&
                    index >= drag.targetIndex &&
                    index < drag.fromIndex
                  ) {
                    translateX = CARD_STRIDE
                  }
                }

                return (
                  <View
                    key={account.id}
                    style={{
                      width: CARD_WIDTH,
                      zIndex: isDragged ? 20 : 1,
                      transform: [{ translateX }, { scale: isDragged ? 1.04 : 1 }],
                    }}
                  >
                    <Pressable
                      onPressIn={() => {
                        pressedIndexRef.current = index
                      }}
                      onPressOut={() => {
                        if (dragRef.current && !panActiveRef.current) {
                          finishDrag()
                        } else if (!dragRef.current) {
                          pressedIndexRef.current = null
                        }
                      }}
                      onLongPress={() => {
                        if (accounts.length < 2) return
                        haptics.tap()
                        updateDrag({ fromIndex: index, targetIndex: index, dx: 0 })
                      }}
                      delayLongPress={220}
                      onPress={() => {
                        if (justDraggedRef.current || dragRef.current) return
                        onOpenAccount(account.id)
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`${account.name}: ${account.balanceLabel}. Hold and drag to reorder.`}
                      className={`bg-card gap-2.5 rounded-xl border p-3.5 ${
                        isDragged ? 'border-primary opacity-95' : 'border-border active:opacity-80'
                      }`}
                    >
                      <View className="flex-row items-center gap-2">
                        <AccountMark
                          icon={account.icon}
                          color={account.color}
                          className="h-7 w-7"
                        />
                        <Text
                          className="text-muted-foreground flex-1 text-xs font-medium"
                          numberOfLines={1}
                        >
                          {account.name}
                        </Text>
                      </View>
                      <Text
                        className="text-foreground text-base font-bold tabular-nums tracking-tight"
                        adjustsFontSizeToFit
                        numberOfLines={1}
                      >
                        {account.balanceLabel}
                      </Text>
                    </Pressable>
                  </View>
                )
              })}
            </ScrollView>
          </View>
        </View>
      ) : null}
    </View>
  )
}
