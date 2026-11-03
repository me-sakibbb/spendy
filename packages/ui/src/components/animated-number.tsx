import * as React from 'react'
import { Animated, Easing } from 'react-native'

import { useReduceMotion } from '../lib/reduce-motion'
import { Text } from './text'

type AnimatedNumberProps = Omit<React.ComponentProps<typeof Text>, 'children'> & {
  /** Exact value in minor units. */
  value: bigint
  /** Formats a value for display, e.g. as BDT. */
  format: (value: bigint) => string
  durationMs?: number
}

const STEPS = 1000n

/**
 * Counts from the previous value to the new one when `value` changes (design: numbers animate
 * when safe-to-spend changes). In-between values are interpolated in bigint, and the last frame
 * always shows `format(value)` exactly.
 */
function AnimatedNumber({ value, format, durationMs = 450, ...props }: AnimatedNumberProps) {
  const reduceMotion = useReduceMotion()
  const [shown, setShown] = React.useState(value)
  const shownRef = React.useRef(value)

  React.useEffect(() => {
    const from = shownRef.current
    if (from === value) return
    if (reduceMotion) {
      shownRef.current = value
      setShown(value)
      return
    }
    const progress = new Animated.Value(0)
    const id = progress.addListener(({ value: t }) => {
      const next = from + ((value - from) * BigInt(Math.round(t * 1000))) / STEPS
      shownRef.current = next
      setShown(next)
    })
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: durationMs,
      easing: Easing.out(Easing.cubic),
      // A JS listener drives the text, so this can't run on the native driver.
      useNativeDriver: false,
    })
    animation.start(() => {
      shownRef.current = value
      setShown(value)
    })
    return () => {
      animation.stop()
      progress.removeListener(id)
    }
  }, [value, durationMs, reduceMotion])

  return <Text {...props}>{format(shown)}</Text>
}

export { AnimatedNumber }
export type { AnimatedNumberProps }
