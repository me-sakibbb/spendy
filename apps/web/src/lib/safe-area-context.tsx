'use client'

import * as React from 'react'
import { Dimensions, StyleSheet, View, type ViewProps, type ViewStyle } from 'react-native'
import type {
  Edge,
  EdgeInsets,
  EdgeMode,
  EdgeRecord,
  Edges,
  InsetChangeNativeCallback,
  Metrics,
  Rect,
  SafeAreaListenerProps,
  SafeAreaProviderProps,
  SafeAreaViewProps,
  WithSafeAreaInsetsProps,
} from 'react-native-safe-area-context'

export type { Edge, EdgeInsets, Edges, Metrics, Rect, SafeAreaProviderProps, SafeAreaViewProps }

const CSS_TRANSITIONS = {
  WebkitTransition: 'webkitTransitionEnd',
  Transition: 'transitionEnd',
  MozTransition: 'transitionend',
  MSTransition: 'msTransitionEnd',
  OTransition: 'oTransitionEnd',
} as const

let supportedTransitionEvent: string | null = null
function getSupportedTransitionEvent(): string {
  if (supportedTransitionEvent != null) return supportedTransitionEvent

  const element = document.createElement('invalidtype')
  supportedTransitionEvent = CSS_TRANSITIONS.Transition
  for (const [key, eventName] of Object.entries(CSS_TRANSITIONS)) {
    if ((element.style as unknown as Record<string, unknown>)[key] !== undefined) {
      supportedTransitionEvent = eventName
      break
    }
  }
  return supportedTransitionEvent
}

let supportedEnv: 'constant' | 'env' | null = null
function getSupportedEnv(): 'constant' | 'env' {
  if (supportedEnv != null) return supportedEnv

  const { CSS } = window
  supportedEnv =
    CSS && CSS.supports && CSS.supports('top: constant(safe-area-inset-top)') ? 'constant' : 'env'
  return supportedEnv
}

function getInset(side: Edge): string {
  return `${getSupportedEnv()}(safe-area-inset-${side})`
}

function createContextElement(): HTMLDivElement {
  const element = document.createElement('div')
  const { style } = element
  style.position = 'fixed'
  style.left = '0'
  style.top = '0'
  style.width = '0'
  style.height = '0'
  style.zIndex = '-1'
  style.overflow = 'hidden'
  style.visibility = 'hidden'
  // Anything faster than this and the callback will be invoked too early with the wrong insets.
  style.transitionDuration = '0.05s'
  style.transitionProperty = 'padding'
  style.transitionDelay = '0s'
  style.paddingTop = getInset('top')
  style.paddingBottom = getInset('bottom')
  style.paddingLeft = getInset('left')
  style.paddingRight = getInset('right')
  return element
}

type ViewRef = React.ComponentRef<typeof View>

type NativeSafeAreaProviderProps = ViewProps & {
  ref?: React.Ref<View>
  children?: React.ReactNode
  onInsetsChange: InsetChangeNativeCallback
}

function NativeSafeAreaProvider({
  children,
  style,
  onInsetsChange,
  ref,
}: NativeSafeAreaProviderProps) {
  const viewRef = React.useRef<ViewRef | null>(null)
  const setRef = React.useCallback(
    (view: ViewRef | null) => {
      viewRef.current = view
      if (typeof ref === 'function') {
        ;(ref as (instance: ViewRef | null) => void)(view)
      } else if (ref != null) {
        ;(ref as React.MutableRefObject<ViewRef | null>).current = view
      }
    },
    [ref],
  )

  React.useEffect(() => {
    if (typeof document === 'undefined') return

    // On react-native-web the view ref is the underlying DOM element.
    const providerElement = viewRef.current as unknown as HTMLElement | null
    const canMeasureProviderElement =
      typeof ResizeObserver !== 'undefined' &&
      providerElement != null &&
      typeof providerElement.getBoundingClientRect === 'function'

    const element = createContextElement()
    document.body.appendChild(element)

    const onEnd = () => {
      const { paddingTop, paddingBottom, paddingLeft, paddingRight } =
        window.getComputedStyle(element)
      const windowInsets: EdgeInsets = {
        top: paddingTop ? parseInt(paddingTop, 10) : 0,
        bottom: paddingBottom ? parseInt(paddingBottom, 10) : 0,
        left: paddingLeft ? parseInt(paddingLeft, 10) : 0,
        right: paddingRight ? parseInt(paddingRight, 10) : 0,
      }
      let insets = windowInsets
      let frame: Rect = {
        x: 0,
        y: 0,
        width: document.documentElement.offsetWidth,
        height: document.documentElement.offsetHeight,
      }
      if (canMeasureProviderElement) {
        const rect = providerElement.getBoundingClientRect()
        insets = {
          top: Math.max(0, windowInsets.top - rect.top),
          bottom: Math.max(0, windowInsets.bottom - (window.innerHeight - rect.bottom)),
          left: Math.max(0, windowInsets.left - rect.left),
          right: Math.max(0, windowInsets.right - (window.innerWidth - rect.right)),
        }
        frame = {
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height,
        }
      }

      onInsetsChange({
        nativeEvent: { insets, frame },
      } as Parameters<InsetChangeNativeCallback>[0])
    }

    const transitionEvent = getSupportedTransitionEvent()
    element.addEventListener(transitionEvent, onEnd)
    window.addEventListener('resize', onEnd)
    onEnd()

    let resizeObserver: ResizeObserver | null = null
    if (canMeasureProviderElement) {
      resizeObserver = new ResizeObserver(onEnd)
      resizeObserver.observe(providerElement)
    }

    return () => {
      element.removeEventListener(transitionEvent, onEnd)
      window.removeEventListener('resize', onEnd)
      resizeObserver?.disconnect()
      element.remove()
    }
  }, [onInsetsChange])

  return (
    <View ref={setRef} style={style}>
      {children}
    </View>
  )
}

const isDev = process.env.NODE_ENV !== 'production'

export const SafeAreaInsetsContext = React.createContext<EdgeInsets | null>(null)
if (isDev) {
  SafeAreaInsetsContext.displayName = 'SafeAreaInsetsContext'
}

export const SafeAreaFrameContext = React.createContext<Rect | null>(null)
if (isDev) {
  SafeAreaFrameContext.displayName = 'SafeAreaFrameContext'
}

export const initialWindowMetrics: Metrics | null = null

export function SafeAreaProvider({
  children,
  initialMetrics,
  initialSafeAreaInsets,
  style,
  ref,
  ...others
}: SafeAreaProviderProps) {
  const parentInsets = React.useContext(SafeAreaInsetsContext)
  const parentFrame = React.useContext(SafeAreaFrameContext)
  const [insets, setInsets] = React.useState<EdgeInsets | null>(
    initialMetrics?.insets ?? initialSafeAreaInsets ?? parentInsets ?? null,
  )
  const [frame, setFrame] = React.useState<Rect>(
    initialMetrics?.frame ??
      parentFrame ?? {
        x: 0,
        y: 0,
        width: Dimensions.get('window').width,
        height: Dimensions.get('window').height,
      },
  )

  const onInsetsChange = React.useCallback<InsetChangeNativeCallback>((event) => {
    const {
      nativeEvent: { frame: nextFrame, insets: nextInsets },
    } = event
    setFrame((curFrame) => {
      if (
        nextFrame &&
        (nextFrame.height !== curFrame.height ||
          nextFrame.width !== curFrame.width ||
          nextFrame.x !== curFrame.x ||
          nextFrame.y !== curFrame.y)
      ) {
        return nextFrame
      }
      return curFrame
    })
    setInsets((curInsets) => {
      if (
        !curInsets ||
        nextInsets.bottom !== curInsets.bottom ||
        nextInsets.left !== curInsets.left ||
        nextInsets.right !== curInsets.right ||
        nextInsets.top !== curInsets.top
      ) {
        return nextInsets
      }
      return curInsets
    })
  }, [])

  return (
    <NativeSafeAreaProvider
      ref={ref}
      style={[styles.fill, style]}
      onInsetsChange={onInsetsChange}
      {...others}
    >
      {insets != null ? (
        <SafeAreaFrameContext.Provider value={frame}>
          <SafeAreaInsetsContext.Provider value={insets}>{children}</SafeAreaInsetsContext.Provider>
        </SafeAreaFrameContext.Provider>
      ) : null}
    </NativeSafeAreaProvider>
  )
}

export function SafeAreaListener({ onChange, style, children, ...others }: SafeAreaListenerProps) {
  return (
    <NativeSafeAreaProvider
      {...others}
      style={[styles.fill, style]}
      onInsetsChange={(e) => {
        onChange({
          insets: e.nativeEvent.insets,
          frame: e.nativeEvent.frame,
        })
      }}
    >
      {children}
    </NativeSafeAreaProvider>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
})

const NO_INSETS_ERROR =
  'No safe area value available. Make sure you are rendering `<SafeAreaProvider>` at the top of your app.'

export function useSafeAreaInsets(): EdgeInsets {
  const insets = React.useContext(SafeAreaInsetsContext)
  if (insets == null) {
    throw new Error(NO_INSETS_ERROR)
  }
  return insets
}

export function useSafeAreaFrame(): Rect {
  const frame = React.useContext(SafeAreaFrameContext)
  if (frame == null) {
    throw new Error(NO_INSETS_ERROR)
  }
  return frame
}

export function withSafeAreaInsets<T extends object>(
  WrappedComponent: React.ComponentType<T & WithSafeAreaInsetsProps>,
) {
  const WithSafeAreaInsets = React.forwardRef<unknown, T>((props, ref) => {
    const insets = useSafeAreaInsets()
    const Component = WrappedComponent as React.ComponentType<Record<string, unknown>>
    return <Component {...(props as Record<string, unknown>)} insets={insets} ref={ref} />
  })
  WithSafeAreaInsets.displayName = `withSafeAreaInsets(${
    WrappedComponent.displayName || WrappedComponent.name || 'Component'
  })`
  return WithSafeAreaInsets
}

const DEFAULT_EDGES: Record<Edge, EdgeMode> = {
  top: 'additive',
  left: 'additive',
  bottom: 'additive',
  right: 'additive',
}

function getEdgeValue(inset: number, current: unknown, mode: EdgeMode | undefined): number {
  const base = typeof current === 'number' ? current : 0
  switch (mode) {
    case 'maximum':
      return Math.max(base, inset)
    case 'additive':
      return base + inset
    case 'off':
    default:
      return base
  }
}

export const SafeAreaView = React.forwardRef<ViewRef, SafeAreaViewProps>(
  ({ style, mode, edges, ...rest }, ref) => {
    const insets = useSafeAreaInsets()
    const edgesRecord = React.useMemo<EdgeRecord>(() => {
      if (edges == null) return DEFAULT_EDGES
      if (Array.isArray(edges)) {
        const record: EdgeRecord = {}
        for (const edge of edges as readonly Edge[]) {
          record[edge] = 'additive'
        }
        return record
      }
      return edges as EdgeRecord
    }, [edges])

    const appliedStyle = React.useMemo(() => {
      const flatStyle = (StyleSheet.flatten(style) ?? {}) as ViewStyle
      if (mode === 'margin') {
        const margin = flatStyle.margin ?? 0
        const marginVertical = flatStyle.marginVertical ?? margin
        const marginHorizontal = flatStyle.marginHorizontal ?? margin
        const marginTop = flatStyle.marginTop ?? marginVertical
        const marginRight = flatStyle.marginRight ?? marginHorizontal
        const marginBottom = flatStyle.marginBottom ?? marginVertical
        const marginLeft = flatStyle.marginLeft ?? marginHorizontal
        const marginStyle: ViewStyle = {
          marginTop: getEdgeValue(insets.top, marginTop, edgesRecord.top),
          marginRight: getEdgeValue(insets.right, marginRight, edgesRecord.right),
          marginBottom: getEdgeValue(insets.bottom, marginBottom, edgesRecord.bottom),
          marginLeft: getEdgeValue(insets.left, marginLeft, edgesRecord.left),
        }
        return [style, marginStyle]
      }

      const padding = flatStyle.padding ?? 0
      const paddingVertical = flatStyle.paddingVertical ?? padding
      const paddingHorizontal = flatStyle.paddingHorizontal ?? padding
      const paddingTop = flatStyle.paddingTop ?? paddingVertical
      const paddingRight = flatStyle.paddingRight ?? paddingHorizontal
      const paddingBottom = flatStyle.paddingBottom ?? paddingVertical
      const paddingLeft = flatStyle.paddingLeft ?? paddingHorizontal
      const paddingStyle: ViewStyle = {
        paddingTop: getEdgeValue(insets.top, paddingTop, edgesRecord.top),
        paddingRight: getEdgeValue(insets.right, paddingRight, edgesRecord.right),
        paddingBottom: getEdgeValue(insets.bottom, paddingBottom, edgesRecord.bottom),
        paddingLeft: getEdgeValue(insets.left, paddingLeft, edgesRecord.left),
      }
      return [style, paddingStyle]
    }, [
      edgesRecord.bottom,
      edgesRecord.left,
      edgesRecord.right,
      edgesRecord.top,
      insets.bottom,
      insets.left,
      insets.right,
      insets.top,
      mode,
      style,
    ])

    return <View style={appliedStyle} {...rest} ref={ref} />
  },
)

SafeAreaView.displayName = 'SafeAreaView'
