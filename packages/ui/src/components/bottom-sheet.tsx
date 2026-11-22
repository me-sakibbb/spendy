import * as React from 'react'
import {
  Animated,
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import {
  useKeyboardOffset,
  useScrollFocusedInput,
  type ScrollViewRef,
} from '../lib/use-keyboard-offset'

type BottomSheetProps = {
  open: boolean
  onClose: () => void
  /** Accessible name of the sheet, e.g. "Transaction details". */
  label: string
  children: React.ReactNode
}

/** Drag the sheet down this far (px), or flick it faster than this (px/ms), to close. */
const DISMISS_DISTANCE = 80
const DISMISS_VELOCITY = 0.5
const OFFSCREEN = 600
const TOP_CLEARANCE = 16
const MIN_SHEET_HEIGHT = 200

/**
 * Backdrop and sliding panel. Lives inside the Modal so it mounts with the Modal's content: the
 * slide-in starts on mount, after react-native-web has rendered the portal.
 */
function SheetPanel({ onClose, label, children }: Omit<BottomSheetProps, 'open'>) {
  const insets = useSafeAreaInsets()
  const { height: windowHeight } = useWindowDimensions()
  const { offset: keyboardOffset, containerHeight, onLayout } = useKeyboardOffset()
  const scrollRef = React.useRef<ScrollViewRef>(null)
  const { onScroll, onViewportLayout } = useScrollFocusedInput(scrollRef, keyboardOffset)
  const translateY = React.useRef(new Animated.Value(OFFSCREEN)).current
  const onCloseRef = React.useRef(onClose)
  onCloseRef.current = onClose

  React.useEffect(() => {
    Animated.spring(translateY, {
      toValue: 0,
      useNativeDriver: false,
      bounciness: 0,
      speed: 18,
    }).start()
  }, [translateY])

  const dismiss = React.useCallback(() => {
    if (Platform.OS !== 'web') Keyboard.dismiss()
    Animated.timing(translateY, {
      toValue: OFFSCREEN,
      duration: 180,
      useNativeDriver: false,
    }).start(() => onCloseRef.current())
  }, [translateY])

  const pan = React.useMemo(() => {
    const settle = () =>
      Animated.spring(translateY, { toValue: 0, useNativeDriver: false, bounciness: 0 }).start()
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 4 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => translateY.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > DISMISS_DISTANCE || g.vy > DISMISS_VELOCITY) dismiss()
        else settle()
      },
      onPanResponderTerminate: settle,
    })
  }, [translateY, dismiss])

  const viewportHeight = containerHeight || windowHeight
  const maxSheetHeight =
    viewportHeight > 0
      ? Math.max(MIN_SHEET_HEIGHT, viewportHeight - insets.top - TOP_CLEARANCE - keyboardOffset)
      : undefined

  return (
    // touch-none keeps web browsers from scrolling the page behind while the sheet is dragged.
    <View
      onLayout={onLayout}
      className="flex-1 touch-none select-none justify-end"
      style={{ paddingTop: insets.top + TOP_CLEARANCE, paddingBottom: keyboardOffset }}
    >
      <Pressable aria-label="Close" className="absolute inset-0 bg-black/50" onPress={dismiss} />
      {/* NativeWind maps className on plain View, not Animated.View, so that one only moves. */}
      <View className="w-full max-w-md self-center">
        <Animated.View style={{ transform: [{ translateY }] }}>
          <View
            role="dialog"
            aria-modal
            aria-label={label}
            className="bg-card border-border overflow-hidden rounded-t-xl border"
            style={maxSheetHeight !== undefined ? { maxHeight: maxSheetHeight } : undefined}
          >
            {/* Drag handle owns PanResponder so dragging never fights inner ScrollViews or inputs. */}
            <View className="w-full items-center py-3.5" {...pan.panHandlers}>
              <View className="bg-border h-1.5 w-10 rounded-full" />
            </View>
            <ScrollView
              ref={scrollRef}
              bounces={false}
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              onScroll={onScroll}
              onLayout={onViewportLayout}
              scrollEventThrottle={16}
              style={{ flexGrow: 0, flexShrink: 1 }}
              contentContainerClassName="px-5"
              contentContainerStyle={{
                paddingBottom: keyboardOffset > 0 ? 20 : insets.bottom + 20,
              }}
            >
              {children}
            </ScrollView>
          </View>
        </Animated.View>
      </View>
    </View>
  )
}

/**
 * Sheet that slides up from the bottom over a dimmed backdrop (RN Modal, so it also works on
 * web through react-native-web). Closes on backdrop tap, Android back, or dragging the handle.
 */
function BottomSheet({ open, onClose, label, children }: BottomSheetProps) {
  return (
    <Modal
      transparent
      visible={open}
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      {open ? (
        <SheetPanel onClose={onClose} label={label}>
          {children}
        </SheetPanel>
      ) : null}
    </Modal>
  )
}

export { BottomSheet }
export type { BottomSheetProps }
