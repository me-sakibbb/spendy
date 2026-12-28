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
  if (!idmHex || idmHex.length < 4) return 'Transit Card'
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
 * Full-screen Rapid Pass NFC card-swipe modal shown both when tapping an NFC card
 * (even from a closed app) and when manually tapping "Tap card to sync" in Connectors.
 * Uses the Wallet Pull & Swipe-In choreography with the flat-vector Dhaka Rapid Pass card.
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

  const cardY = useRef(new Animated.Value(reduceMotion ? 0 : 28)).current
  const cardTilt = useRef(new Animated.Value(0)).current
  const cardScale = useRef(new Animated.Value(reduceMotion ? 1 : 0.92)).current
  const pocketY = useRef(new Animated.Value(reduceMotion ? 54 : 0)).current
  const pocketOpacity = useRef(new Animated.Value(reduceMotion ? 0 : 1)).current
  const sheenX = useRef(new Animated.Value(-260)).current
  const pulse = useRef(new Animated.Value(0)).current
  const listFade = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current
  const listSlide = useRef(new Animated.Value(reduceMotion ? 0 : 14)).current

  useEffect(() => {
    if (reduceMotion) {
      cardY.setValue(0)
      cardTilt.setValue(0)
      cardScale.setValue(1)
      const showPocket = state.phase === 'scanning' || state.phase === 'processing'
      pocketY.setValue(showPocket ? 0 : 54)
      pocketOpacity.setValue(showPocket ? 1 : 0)
      listFade.setValue(1)
      listSlide.setValue(0)
      return
    }

    if (state.phase === 'scanning') {
      cardTilt.setValue(0)
      cardScale.setValue(0.92)
      pocketY.setValue(0)
      pocketOpacity.setValue(1)
      listFade.setValue(1)
      listSlide.setValue(0)
      cardY.setValue(30)
      pulse.setValue(0)

      const breathe = Animated.loop(
        Animated.sequence([
          Animated.timing(cardY, {
            toValue: 22,
            duration: 1050,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(cardY, {
            toValue: 30,
            duration: 1050,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
      )

      const ringLoop = Animated.loop(
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1600,
          easing: Easing.out(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      )

      breathe.start()
      ringLoop.start()
      return () => {
        breathe.stop()
        ringLoop.stop()
      }
    }

    if (state.phase === 'processing') {
      cardTilt.setValue(0)
      cardScale.setValue(0.95)
      pocketY.setValue(0)
      pocketOpacity.setValue(1)
      listFade.setValue(1)
      listSlide.setValue(0)
      cardY.setValue(18)
      pulse.setValue(0)

      const pullLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(cardY, {
            toValue: 12,
            duration: 360,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(cardY, {
            toValue: 18,
            duration: 360,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
      )

      const ringLoop = Animated.loop(
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1100,
          easing: Easing.out(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      )

      pullLoop.start()
      ringLoop.start()
      return () => {
        pullLoop.stop()
        ringLoop.stop()
      }
    }

    if (state.phase === 'result' || state.phase === 'error') {
      cardY.setValue(30)
      cardTilt.setValue(0)
      cardScale.setValue(0.92)
      pocketY.setValue(0)
      pocketOpacity.setValue(1)
      sheenX.setValue(-260)
      listFade.setValue(0)
      listSlide.setValue(14)

      Animated.sequence([
        // 1. Card slides up out of the wallet pocket while pocket recedes
        Animated.parallel([
          Animated.timing(cardY, {
            toValue: -18,
            duration: 340,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(cardScale, {
            toValue: 0.98,
            duration: 340,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(cardTilt, {
            toValue: 1,
            duration: 280,
            easing: Easing.out(Easing.quad),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(pocketY, {
            toValue: 54,
            duration: 340,
            easing: Easing.in(Easing.cubic),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(pocketOpacity, {
            toValue: 0,
            duration: 280,
            easing: Easing.in(Easing.quad),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
        // 2. Card springs into resting hero position
        Animated.parallel([
          Animated.spring(cardY, {
            toValue: 0,
            damping: 15,
            stiffness: 185,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.spring(cardScale, {
            toValue: 1,
            damping: 15,
            stiffness: 185,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.spring(cardTilt, {
            toValue: 0,
            damping: 15,
            stiffness: 185,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
        // 3. Flat sheen sweep + transaction list entrance
        Animated.parallel([
          Animated.timing(sheenX, {
            toValue: 440,
            duration: 540,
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
    cardScale,
    cardTilt,
    cardY,
    listFade,
    listSlide,
    pocketOpacity,
    pocketY,
    pulse,
    reduceMotion,
    sheenX,
    state.phase,
  ])

  const rotate = cardTilt.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '-2deg'],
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

  const badgeBg =
    state.phase === 'error'
      ? 'rgba(195, 34, 34, 0.22)'
      : state.phase === 'result' && !state.result.linked
        ? 'rgba(147, 160, 154, 0.16)'
        : 'rgba(61, 220, 151, 0.14)'

  const badgeTextColor =
    state.phase === 'error'
      ? '#FF8A7A'
      : state.phase === 'result' && !state.result.linked
        ? '#93A09A'
        : '#3DDC97'

  const cardIdLabel =
    state.phase === 'result'
      ? maskCardIdm(state.result.cardIdm)
      : state.phase === 'processing'
        ? maskCardIdm(state.cardIdm)
        : 'Transit Card'

  const balanceLabel =
    state.phase === 'result'
      ? state.result.balanceMinor !== null
        ? formatMoney(state.result.balanceMinor, 'BDT', FIAT_CURRENCIES.BDT.scale)
        : 'Balance unavailable'
      : state.phase === 'processing'
        ? 'Reading chip…'
        : state.phase === 'scanning'
          ? state.nfcEnabled
            ? 'Hold card to phone'
            : 'Turn on NFC'
          : 'Read failed'

  const pocketLabel =
    state.phase === 'processing'
      ? 'Pulling card data…'
      : state.phase === 'scanning' && !state.nfcEnabled
        ? 'Turn on NFC'
        : 'Tap Rapid Pass'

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
        <View className="flex-row items-center justify-between pb-3">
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

        {/* Wallet Pull & Swipe-In Stage */}
        <View className="relative overflow-hidden py-2">
          <Animated.View
            style={{
              transform: [{ translateY: cardY }, { rotate }, { scale: cardScale }],
            }}
          >
            <View
              className="overflow-hidden rounded-[20px] border p-4"
              style={{
                aspectRatio: 1.586,
                backgroundColor: '#0B0F0E',
                borderColor: 'rgba(61, 220, 151, 0.35)',
                shadowColor: '#000000',
                shadowOffset: { width: 0, height: 14 },
                shadowOpacity: 0.32,
                shadowRadius: 24,
                elevation: 10,
              }}
            >
              {/* Subtle decorative hairline rings in upper-right */}
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  right: -38,
                  top: -38,
                  width: 136,
                  height: 136,
                  borderRadius: 68,
                  borderWidth: 1,
                  borderColor: 'rgba(61, 220, 151, 0.12)',
                }}
              />
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  right: -18,
                  top: -18,
                  width: 88,
                  height: 88,
                  borderRadius: 44,
                  borderWidth: 1,
                  borderColor: 'rgba(61, 220, 151, 0.07)',
                }}
              />

              {/* Flat translucent sheen sweep on sync */}
              {!reduceMotion && state.phase === 'result' ? (
                <Animated.View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    top: -40,
                    bottom: -40,
                    width: 82,
                    backgroundColor: 'rgba(61, 220, 151, 0.14)',
                    transform: [{ translateX: sheenX }, { skewX: '-22deg' }],
                  }}
                />
              ) : null}

              <View className="flex-1 justify-between">
                {/* Top row: Icon well + title + status pill */}
                <View className="flex-row items-start justify-between">
                  <View className="flex-row items-center gap-2.5">
                    <View
                      className="h-9 w-9 items-center justify-center rounded-full"
                      style={{ backgroundColor: 'rgba(61, 220, 151, 0.14)' }}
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

                  <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: badgeBg }}>
                    <Text className="text-[11px] font-semibold" style={{ color: badgeTextColor }}>
                      {cardBadge}
                    </Text>
                  </View>
                </View>

                {/* Middle row: Minimal flat card chip + contactless mark */}
                <View className="flex-row items-center justify-between">
                  <View
                    className="h-6 w-9 justify-center overflow-hidden rounded-[6px] border"
                    style={{
                      backgroundColor: '#CBE0D5',
                      borderColor: 'rgba(61, 220, 151, 0.4)',
                    }}
                  >
                    <View
                      className="h-px w-full"
                      style={{ backgroundColor: '#1D2522', opacity: 0.35 }}
                    />
                    <View
                      className="mt-1.5 h-px w-full"
                      style={{ backgroundColor: '#1D2522', opacity: 0.35 }}
                    />
                  </View>
                  <Icon name="wifi" size={16} color="rgba(61, 220, 151, 0.7)" />
                </View>

                {/* Bottom row: Balance + FeliCa / RF pulse */}
                <View className="flex-row items-end justify-between">
                  <View className="gap-0.5">
                    <Text
                      className="text-[10px] font-semibold uppercase tracking-wider"
                      style={{ color: '#93A09A' }}
                    >
                      Card balance
                    </Text>
                    <Text className="text-2xl font-bold tabular-nums" style={{ color: '#EEF3F0' }}>
                      {balanceLabel}
                    </Text>
                  </View>

                  <View className="flex-row items-center gap-2">
                    <Text
                      className="text-[10px] font-semibold uppercase tracking-wider"
                      style={{ color: '#93A09A' }}
                    >
                      FeliCa
                    </Text>
                    <View className="items-center justify-center">
                      {(state.phase === 'scanning' && state.nfcEnabled) ||
                      state.phase === 'processing' ? (
                        <Animated.View
                          pointerEvents="none"
                          style={{
                            position: 'absolute',
                            width: 34,
                            height: 34,
                            borderRadius: 17,
                            borderWidth: 2,
                            borderColor: '#3DDC97',
                            opacity: pulseOpacity,
                            transform: [{ scale: pulseScale }],
                          }}
                        />
                      ) : null}
                      <View
                        className="h-8 w-8 items-center justify-center rounded-full"
                        style={{ backgroundColor: 'rgba(238, 243, 240, 0.08)' }}
                      >
                        <Icon name="wifi" size={16} color="#3DDC97" />
                      </View>
                    </View>
                  </View>
                </View>
              </View>
            </View>
          </Animated.View>

          {/* Midnight Mint Spendy Wallet Pocket */}
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: -14,
              height: 110,
              zIndex: 10,
              opacity: pocketOpacity,
              transform: [{ translateY: pocketY }],
              backgroundColor: '#141A18',
              borderColor: '#232C29',
              borderWidth: 1,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              borderBottomLeftRadius: 18,
              borderBottomRightRadius: 18,
              paddingHorizontal: 20,
              paddingTop: 12,
              shadowColor: '#000000',
              shadowOffset: { width: 0, height: -8 },
              shadowOpacity: 0.35,
              shadowRadius: 18,
              elevation: 12,
            }}
          >
            <View className="flex-row items-center justify-between">
              <View className="h-1 w-12 rounded-full" style={{ backgroundColor: '#232C29' }} />
              <View
                className="flex-row items-center gap-1.5 rounded-full px-2.5 py-1"
                style={{ backgroundColor: '#0E7A4F' }}
              >
                <View className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: '#FFFFFF' }} />
                <Text className="text-[10px] font-semibold" style={{ color: '#FFFFFF' }}>
                  Spendy
                </Text>
              </View>
              <View className="h-1 w-12 rounded-full" style={{ backgroundColor: '#232C29' }} />
            </View>
            <View className="mt-4 flex-row items-center justify-center gap-2">
              <Icon name="wifi" size={14} color="#3DDC97" />
              <Text className="text-xs font-medium" style={{ color: '#93A09A' }}>
                {pocketLabel}
              </Text>
            </View>
          </Animated.View>
        </View>

        {/* Body */}
        <Animated.View
          className="mt-4 flex-1"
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
