import * as React from 'react'
import { Animated, Easing, View } from 'react-native'

import { USE_NATIVE_DRIVER } from '../lib/native-driver'
import { useReduceMotion } from '../lib/reduce-motion'
import { cn } from '../lib/utils'
import type { DonutSegment } from './donut-geometry'
import { DonutRings } from './donut-rings'

type DonutChartProps = {
  segments: readonly DonutSegment[]
  size?: number
  thickness?: number
  /** Dims every other slice, e.g. while a list row is pressed. */
  activeKey?: string | null
  /** Shown in the hole, e.g. the total. */
  children?: React.ReactNode
  /** Spoken summary; the rings themselves are hidden from screen readers. */
  label: string
  className?: string
}

/**
 * Share-of-total ring (category breakdown, F24). Eases in when shown; reduced motion skips it.
 * `text-foreground` on the wrapper feeds the faint track (currentColor) in both themes.
 */
function DonutChart({
  segments,
  size = 168,
  thickness = 18,
  activeKey,
  children,
  label,
  className,
}: DonutChartProps) {
  const reduceMotion = useReduceMotion()
  const progress = React.useRef(new Animated.Value(reduceMotion ? 1 : 0)).current

  React.useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1)
      return
    }
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 520,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: USE_NATIVE_DRIVER,
    })
    animation.start()
    return () => animation.stop()
  }, [progress, reduceMotion])

  return (
    <View
      role="img"
      aria-label={label}
      className={cn('text-foreground items-center justify-center', className)}
      style={{ width: size, height: size }}
    >
      <Animated.View
        style={{
          opacity: progress,
          transform: [
            { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
            {
              rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ['-35deg', '0deg'] }),
            },
          ],
        }}
      >
        <DonutRings segments={segments} size={size} thickness={thickness} activeKey={activeKey} />
      </Animated.View>
      <View className="absolute inset-0 items-center justify-center" pointerEvents="none">
        {children}
      </View>
    </View>
  )
}

export { DonutChart }
export type { DonutChartProps, DonutSegment }
