import * as React from 'react'
import { Animated } from 'react-native'

import { cn } from '../lib/utils'
import { USE_NATIVE_DRIVER } from '../lib/native-driver'
import { useReduceMotion } from '../lib/reduce-motion'

/** Placeholder block shaped like the content that is loading, with a slow pulse. */
function Skeleton({ className }: { className?: string }) {
  const reduceMotion = useReduceMotion()
  const opacity = React.useRef(new Animated.Value(1)).current

  React.useEffect(() => {
    if (reduceMotion) return
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.5,
          duration: 700,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: USE_NATIVE_DRIVER }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [opacity, reduceMotion])

  return (
    <Animated.View
      aria-hidden
      style={{ opacity }}
      className={cn('bg-secondary rounded-md', className)}
    />
  )
}

export { Skeleton }
