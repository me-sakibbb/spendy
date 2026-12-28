import { FIAT_CURRENCIES, formatMoney } from '@spendy/core'
import { AccountMark, Button, Icon, Text, USE_NATIVE_DRIVER, useReduceMotion } from '@spendy/ui'
import { useEffect, useRef } from 'react'
import { Animated, Easing, Modal, Pressable, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useServices } from '../../provider/services'
import type { RapidPassSyncedItem } from './hooks'
import type { NfcTapState } from './nfc-tap-context'

function formatDhakaTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Dhaka',
  })
}

function maskCardIdm(idmHex: string | undefined): string {
  if (!idmHex || idmHex.length < 4) return 'Rapid Pass'
  return `•••• ${idmHex.slice(-4).toUpperCase()}`
}

function CardTransactionRow({
  item,
  onPress,
}: {
  item: RapidPassSyncedItem
  onPress?: () => void
}) {
  const isRecharge = item.kind === 'recharge'
  const formatted = formatMoney(item.amountMinor, 'BDT', FIAT_CURRENCIES.BDT.scale)
  const signedAmount = isRecharge ? `+${formatted}` : `-${formatted}`
  const iconName = isRecharge ? 'arrow-down-left' : 'train-front'
  const when = formatDhakaTimestamp(item.occurredAt)

  const content = (
    <View className="bg-card border-border flex-row items-center gap-3 rounded-xl border px-3.5 py-3">
      <AccountMark icon={iconName} />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-sm font-medium" numberOfLines={1}>
          {item.title}
        </Text>
        <Text className="text-muted-foreground text-xs" numberOfLines={1}>
          {when}
        </Text>
      </View>
      <Text
        className={`text-sm font-semibold tabular-nums ${
          isRecharge ? 'text-income' : 'text-expense'
        }`}
      >
        {signedAmount}
      </Text>
      {onPress ? <Icon name="chevron-right" size={16} className="text-muted-foreground" /> : null}
    </View>
  )

  if (!onPress) return content

  return (
    <Pressable onPress={onPress} accessibilityRole="button">
      {content}
    </Pressable>
  )
}

/**
 * Full-screen Midnight Mint card-swipe modal shown both when tapping an NFC card
 * (even from a closed app) and when manually tapping "Tap card to sync" in Connectors.
 */
export function NfcSwipeOverlay({
  state,
  onDismiss,
  onRetry,
}: {
  state: Exclude<NfcTapState, { phase: 'idle' }>
  onDismiss: () => void
  onRetry: () => void
}) {
  const router = useAppRouter()
  const { nfcReader } = useServices()
  const insets = useSafeAreaInsets()
  const reduceMotion = useReduceMotion()

  const cardSlide = useRef(new Animated.Value(reduceMotion ? 0 : -28)).current
  const cardTilt = useRef(new Animated.Value(reduceMotion ? 0 : 1)).current
  const cardScale = useRef(new Animated.Value(reduceMotion ? 1 : 0.92)).current
  const cardOpacity = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current
  const shimmerX = useRef(new Animated.Value(-260)).current
  const pulse = useRef(new Animated.Value(0)).current
  const listFade = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current
  const listSlide = useRef(new Animated.Value(reduceMotion ? 0 : 14)).current

  useEffect(() => {
    if (reduceMotion) {
      cardSlide.setValue(0)
      cardTilt.setValue(0)
      cardScale.setValue(1)
      cardOpacity.setValue(1)
      listFade.setValue(1)
      listSlide.setValue(0)
      return
    }

    if (state.phase === 'scanning' || state.phase === 'processing') {
      cardSlide.setValue(0)
      cardTilt.setValue(0)
      cardScale.setValue(1)
      cardOpacity.setValue(1)
      listFade.setValue(1)
      listSlide.setValue(0)

      pulse.setValue(0)
      const loop = Animated.loop(
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1600,
          easing: Easing.out(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      )
      loop.start()
      return () => loop.stop()
    }

    if (state.phase === 'result' || state.phase === 'error') {
      cardSlide.setValue(-28)
      cardTilt.setValue(1)
      cardScale.setValue(0.92)
      cardOpacity.setValue(0)
      shimmerX.setValue(-260)
      listFade.setValue(0)
      listSlide.setValue(14)

      Animated.sequence([
        Animated.parallel([
          Animated.spring(cardSlide, {
            toValue: 0,
            damping: 16,
            stiffness: 180,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.spring(cardTilt, {
            toValue: 0,
            damping: 16,
            stiffness: 180,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.spring(cardScale, {
            toValue: 1,
            damping: 16,
            stiffness: 180,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(cardOpacity, {
            toValue: 1,
            duration: 220,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
        Animated.parallel([
          Animated.timing(shimmerX, {
            toValue: 420,
            duration: 520,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(listFade, {
            toValue: 1,
            duration: 240,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(listSlide, {
            toValue: 0,
            duration: 240,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
      ]).start()
    }
    return undefined
  }, [
    cardOpacity,
    cardScale,
    cardSlide,
    cardTilt,
    listFade,
    listSlide,
    pulse,
    reduceMotion,
    shimmerX,
    state.phase,
  ])

  const rotate = cardTilt.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '-3.5deg'],
  })

  const pulseScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.85],
  })
  const pulseOpacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.45, 0],
  })

  const navigateAndClose = (href: string) => {
    onDismiss()
    router.push(href)
  }

  const cardTitle =
    state.phase === 'result'
      ? state.result.connectorName
      : state.phase === 'scanning'
        ? (state.connector?.displayName ?? 'Rapid Pass')
        : 'Rapid Pass'

  const cardBadge =
    state.phase === 'result'
      ? state.result.linked
        ? 'Synced'
        : 'Not linked'
      : state.phase === 'processing'
        ? 'Reading'
        : state.phase === 'scanning'
          ? state.nfcEnabled
            ? 'Ready'
            : 'NFC off'
          : 'Error'

  const cardIdLabel =
    state.phase === 'result'
      ? maskCardIdm(state.result.cardIdm)
      : state.phase === 'processing'
        ? maskCardIdm(state.cardIdm)
        : 'Dhaka Transit'

  const balanceLabel =
    state.phase === 'result'
      ? state.result.balanceMinor !== null
        ? formatMoney(state.result.balanceMinor, 'BDT', FIAT_CURRENCIES.BDT.scale)
        : 'Balance unavailable'
      : state.phase === 'processing'
        ? 'Reading card…'
        : state.phase === 'scanning'
          ? state.nfcEnabled
            ? 'Hold card to phone'
            : 'Turn on NFC'
          : 'Read failed'

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onDismiss}>
      <View
        className="bg-background flex-1 px-5"
        style={{
          paddingTop: insets.top + 16,
          paddingBottom: insets.bottom + 20,
        }}
      >
        {/* Header */}
        <View className="flex-row items-center justify-between pb-4">
          <View className="flex-row items-center gap-2">
            <Icon name="wifi" size={18} className="text-link" />
            <Text className="text-sm font-semibold tracking-tight">Rapid Pass NFC</Text>
          </View>
          <Pressable
            onPress={onDismiss}
            hitSlop={12}
            accessibilityLabel="Close"
            accessibilityRole="button"
            className="bg-secondary h-9 w-9 items-center justify-center rounded-full"
          >
            <Icon name="x" size={18} className="text-foreground" />
          </Pressable>
        </View>

        {/* Animated Transit Card */}
        <Animated.View
          style={{
            opacity: cardOpacity,
            transform: [{ translateY: cardSlide }, { rotate }, { scale: cardScale }],
          }}
        >
          <View
            className="overflow-hidden rounded-[24px] border p-5"
            style={{
              backgroundColor: '#0B0F0E',
              borderColor: 'rgba(61, 220, 151, 0.35)',
            }}
          >
            {/* Shimmer sweep */}
            {!reduceMotion && state.phase === 'result' ? (
              <Animated.View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  top: -40,
                  bottom: -40,
                  width: 90,
                  backgroundColor: 'rgba(61, 220, 151, 0.14)',
                  transform: [{ translateX: shimmerX }, { skewX: '-22deg' }],
                }}
              />
            ) : null}

            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-2.5">
                <View
                  className="h-9 w-9 items-center justify-center rounded-full"
                  style={{ backgroundColor: 'rgba(61, 220, 151, 0.16)' }}
                >
                  <Icon name="train-front" size={18} color="#3DDC97" />
                </View>
                <View>
                  <Text className="text-base font-semibold" style={{ color: '#EEF3F0' }}>
                    {cardTitle}
                  </Text>
                  <Text className="text-xs" style={{ color: '#93A09A' }}>
                    {cardIdLabel}
                  </Text>
                </View>
              </View>

              <View
                className="rounded-full px-2.5 py-1"
                style={{ backgroundColor: 'rgba(61, 220, 151, 0.14)' }}
              >
                <Text className="text-xs font-semibold" style={{ color: '#3DDC97' }}>
                  {cardBadge}
                </Text>
              </View>
            </View>

            <View className="mt-6 flex-row items-end justify-between">
              <View className="gap-1">
                <Text className="text-xs uppercase tracking-wider" style={{ color: '#93A09A' }}>
                  Card balance
                </Text>
                <Text className="text-2xl font-bold tabular-nums" style={{ color: '#EEF3F0' }}>
                  {balanceLabel}
                </Text>
              </View>

              <View className="items-center justify-center">
                {(state.phase === 'scanning' && state.nfcEnabled) ||
                state.phase === 'processing' ? (
                  <Animated.View
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      width: 38,
                      height: 38,
                      borderRadius: 19,
                      borderWidth: 2,
                      borderColor: '#3DDC97',
                      opacity: pulseOpacity,
                      transform: [{ scale: pulseScale }],
                    }}
                  />
                ) : null}
                <View
                  className="h-9 w-9 items-center justify-center rounded-full"
                  style={{ backgroundColor: 'rgba(238, 243, 240, 0.08)' }}
                >
                  <Icon name="wifi" size={18} color="#3DDC97" />
                </View>
              </View>
            </View>
          </View>
        </Animated.View>

        {/* Body */}
        <Animated.View
          className="mt-5 flex-1"
          style={{
            opacity: listFade,
            transform: [{ translateY: listSlide }],
          }}
        >
          {state.phase === 'scanning' ? (
            <View className="flex-1 justify-between">
              <View className="bg-card border-border items-center gap-2 rounded-2xl border p-5">
                <Text role="heading" className="text-base font-semibold">
                  {state.nfcEnabled ? 'Ready to scan' : 'NFC is turned off'}
                </Text>
                <Text className="text-muted-foreground text-center text-sm leading-5">
                  {state.nfcEnabled
                    ? 'Hold your Rapid Pass or MRT Pass steady against the back of your phone.'
                    : 'Enable NFC in your device settings to read your Rapid Pass card.'}
                </Text>
              </View>

              <View className="flex-row gap-3 pt-4">
                <Button variant="secondary" className="flex-1" onPress={onDismiss}>
                  <Text>Cancel</Text>
                </Button>
                {!state.nfcEnabled ? (
                  <Button
                    className="flex-1"
                    onPress={() => {
                      void nfcReader?.openSettings()
                    }}
                  >
                    <Text>Open NFC Settings</Text>
                  </Button>
                ) : null}
              </View>
            </View>
          ) : null}

          {state.phase === 'processing' ? (
            <View className="bg-card border-border items-center gap-2 rounded-2xl border p-5">
              <Text role="heading" className="text-base font-semibold">
                Syncing card history…
              </Text>
              <Text className="text-muted-foreground text-center text-sm">
                Checking recent trips and recharges against your ledger.
              </Text>
            </View>
          ) : null}

          {state.phase === 'error' ? (
            <View className="flex-1 justify-between">
              <View className="bg-card border-border items-center gap-3 rounded-2xl border p-5">
                <AccountMark icon="alert-circle" />
                <Text role="heading" className="text-base font-semibold">
                  Could not read card
                </Text>
                <Text className="text-muted-foreground text-center text-sm leading-5">
                  {state.message}
                </Text>
              </View>

              <View className="flex-row gap-3 pt-4">
                <Button variant="secondary" className="flex-1" onPress={onDismiss}>
                  <Text>Close</Text>
                </Button>
                {state.connector ? (
                  <Button className="flex-1" onPress={onRetry}>
                    <Text>Try again</Text>
                  </Button>
                ) : null}
              </View>
            </View>
          ) : null}

          {state.phase === 'result' ? (
            <View className="flex-1 justify-between">
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ gap: 10, paddingBottom: 12 }}
              >
                {state.result.linked ? (
                  state.result.newItems.length > 0 ? (
                    <>
                      <View className="flex-row items-center justify-between px-1">
                        <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                          {state.result.newItems.length}{' '}
                          {state.result.newItems.length === 1
                            ? 'new transaction queued'
                            : 'new transactions queued'}
                        </Text>
                        <Text className="text-link text-xs font-medium">Tap to review</Text>
                      </View>
                      {state.result.newItems.map((item, idx) => (
                        <CardTransactionRow
                          key={item.importId ?? `${item.occurredAt}-${idx}`}
                          item={item}
                          onPress={
                            item.importId
                              ? () => navigateAndClose(ROUTES.addFromSmsImport(item.importId!))
                              : undefined
                          }
                        />
                      ))}
                    </>
                  ) : (
                    <View className="gap-3">
                      <View className="bg-card border-border items-center gap-2 rounded-2xl border p-5">
                        <AccountMark icon="check-circle-2" />
                        <Text role="heading" className="text-base font-semibold">
                          No new transactions found
                        </Text>
                        <Text className="text-muted-foreground text-center text-sm leading-5">
                          Your card is already up to date.
                        </Text>
                      </View>

                      {state.result.recentCardItems[0] ? (
                        <View className="gap-2">
                          <Text className="text-muted-foreground px-1 text-xs font-semibold uppercase tracking-wider">
                            Latest on card
                          </Text>
                          <CardTransactionRow item={state.result.recentCardItems[0]} />
                        </View>
                      ) : null}
                    </View>
                  )
                ) : (
                  <View className="gap-3">
                    <View className="bg-card border-border gap-1.5 rounded-2xl border p-4">
                      <Text className="text-sm font-semibold">Rapid Pass is not connected yet</Text>
                      <Text className="text-muted-foreground text-xs leading-4">
                        Connect your card in Settings to queue trips and recharges into Home Pending
                        automatically.
                      </Text>
                    </View>

                    {state.result.recentCardItems.length > 0 ? (
                      <>
                        <Text className="text-muted-foreground px-1 text-xs font-semibold uppercase tracking-wider">
                          Recent on card (not saved yet)
                        </Text>
                        {state.result.recentCardItems.map((item, idx) => (
                          <CardTransactionRow key={`${item.occurredAt}-${idx}`} item={item} />
                        ))}
                      </>
                    ) : (
                      <View className="bg-card border-border items-center gap-1.5 rounded-2xl border p-5">
                        <Text className="text-sm font-medium">No trips found on this card yet</Text>
                        <Text className="text-muted-foreground text-center text-xs">
                          Connect this card so future rides are tracked automatically.
                        </Text>
                      </View>
                    )}
                  </View>
                )}
              </ScrollView>

              <View className="flex-row gap-3 pt-3">
                {state.result.linked ? (
                  state.result.newItems.length > 0 ? (
                    <>
                      <Button variant="secondary" className="flex-1" onPress={onDismiss}>
                        <Text>Done</Text>
                      </Button>
                      <Button className="flex-1" onPress={() => navigateAndClose(ROUTES.home)}>
                        <Text>Review pending</Text>
                      </Button>
                    </>
                  ) : (
                    <Button className="flex-1" onPress={onDismiss}>
                      <Text>Done</Text>
                    </Button>
                  )
                ) : (
                  <>
                    <Button variant="secondary" className="flex-1" onPress={onDismiss}>
                      <Text>Close</Text>
                    </Button>
                    <Button className="flex-1" onPress={() => navigateAndClose(ROUTES.connectors)}>
                      <Text>Connect Rapid Pass</Text>
                    </Button>
                  </>
                )}
              </View>
            </View>
          ) : null}
        </Animated.View>
      </View>
    </Modal>
  )
}
