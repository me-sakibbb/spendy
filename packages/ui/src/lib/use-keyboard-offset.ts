import * as React from 'react'
import {
  Keyboard,
  Platform,
  TextInput,
  type KeyboardEvent,
  type KeyboardMetrics,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollView,
} from 'react-native'

export type ScrollViewRef = React.ComponentRef<typeof ScrollView>

type Frame = { y: number; height: number }

function computeOffset(frame: Frame | null, metrics: KeyboardMetrics | null): number {
  if (!metrics) return 0
  if (frame && frame.height > 0 && metrics.screenY > 0) {
    return Math.max(0, Math.round(frame.y + frame.height - metrics.screenY))
  }
  return Math.max(0, Math.round(metrics.height))
}

/**
 * Bottom inset (dp) occupied by the soft keyboard relative to a container view.
 *
 * Reads `Keyboard.metrics()` on mount (so sheets/screens opened while the keyboard is already up
 * shift immediately) and accounts for edge-to-edge Android `<Modal>` windows. No-op on web.
 */
export function useKeyboardOffset() {
  const frameRef = React.useRef<Frame | null>(null)
  const metricsRef = React.useRef<KeyboardMetrics | null>(
    Platform.OS !== 'web' && Keyboard.isVisible() ? (Keyboard.metrics() ?? null) : null,
  )
  const [containerHeight, setContainerHeight] = React.useState(0)
  const [offset, setOffset] = React.useState(() =>
    Platform.OS === 'web' ? 0 : computeOffset(null, metricsRef.current),
  )

  const sync = React.useCallback(() => {
    setOffset(computeOffset(frameRef.current, metricsRef.current))
  }, [])

  React.useEffect(() => {
    if (Platform.OS === 'web') return

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'

    const onShow = (event: KeyboardEvent) => {
      metricsRef.current = event.endCoordinates
      Keyboard.scheduleLayoutAnimation(event)
      sync()
    }
    const onHide = (event: KeyboardEvent) => {
      metricsRef.current = null
      Keyboard.scheduleLayoutAnimation(event)
      sync()
    }

    const showSub = Keyboard.addListener(showEvent, onShow)
    const hideSub = Keyboard.addListener(hideEvent, onHide)

    metricsRef.current = Keyboard.isVisible() ? (Keyboard.metrics() ?? null) : null
    sync()

    return () => {
      showSub.remove()
      hideSub.remove()
    }
  }, [sync])

  const onLayout = React.useCallback(
    (event: LayoutChangeEvent) => {
      const { y, height } = event.nativeEvent.layout
      frameRef.current = { y, height }
      setContainerHeight(height)
      if (Platform.OS !== 'web') sync()
    },
    [sync],
  )

  return { offset, containerHeight, onLayout }
}

const INPUT_BOTTOM_MARGIN = 24
const INPUT_TOP_MARGIN = 16

/**
 * Keeps the currently focused TextInput inside `scrollRef` scrolled into view after the viewport
 * shrinks for the soft keyboard. Only scrolls if the focused input is a descendant of `scrollRef`.
 */
export function useScrollFocusedInput(
  scrollRef: React.RefObject<ScrollViewRef | null>,
  keyboardOffset: number,
) {
  const scrollOffsetRef = React.useRef(0)
  const [viewportHeight, setViewportHeight] = React.useState(0)

  const onScroll = React.useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollOffsetRef.current = event.nativeEvent.contentOffset.y
  }, [])

  const onViewportLayout = React.useCallback((event: LayoutChangeEvent) => {
    setViewportHeight(event.nativeEvent.layout.height)
  }, [])

  React.useEffect(() => {
    if (Platform.OS === 'web' || keyboardOffset <= 0 || viewportHeight <= 0) return

    const frame = requestAnimationFrame(() => {
      const scroll = scrollRef.current
      const focused = TextInput.State.currentlyFocusedInput()
      if (!scroll || !focused) return

      const innerView = (
        scroll as ScrollViewRef & { getInnerViewRef?: () => unknown }
      ).getInnerViewRef?.()
      if (!innerView) return

      const measurable = focused as unknown as {
        measureLayout?: (
          relativeToNativeComponentRef: unknown,
          onSuccess: (x: number, y: number, width: number, height: number) => void,
          onFail: () => void,
        ) => void
      }

      measurable.measureLayout?.(
        innerView,
        (_x, inputY, _width, inputHeight) => {
          const currentOffset = scrollOffsetRef.current
          const visibleBottom = currentOffset + viewportHeight
          const inputBottom = inputY + inputHeight

          if (inputBottom + INPUT_BOTTOM_MARGIN > visibleBottom) {
            scroll.scrollTo({
              y: Math.max(0, inputBottom + INPUT_BOTTOM_MARGIN - viewportHeight),
              animated: true,
            })
          } else if (inputY - INPUT_TOP_MARGIN < currentOffset) {
            scroll.scrollTo({
              y: Math.max(0, inputY - INPUT_TOP_MARGIN),
              animated: true,
            })
          }
        },
        () => {
          // Focused input isn't inside this ScrollView (e.g. a Modal is open above this screen).
        },
      )
    })

    return () => cancelAnimationFrame(frame)
  }, [scrollRef, keyboardOffset, viewportHeight])

  return { onScroll, onViewportLayout }
}
