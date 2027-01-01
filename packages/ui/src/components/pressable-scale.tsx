import * as React from 'react'
import { Animated, Pressable, View } from 'react-native'

import { USE_NATIVE_DRIVER } from '../lib/native-driver'
import { useReduceMotion } from '../lib/reduce-motion'

type PressableScaleProps = React.ComponentProps<typeof Pressable> & {
  /** Scale while pressed. */
  pressedScale?: number
  /** Optional classes for the outer animated wrapper (e.g. `grow` in equal-height flex rows). */
  containerClassName?: string
}

/** Pressable that shrinks slightly while held: press feedback within one frame. */
function PressableScale({
  pressedScale = 0.97,
  containerClassName,
  onPressIn,
  onPressOut,
  children,
  ...props
}: PressableScaleProps) {
  const reduceMotion = useReduceMotion()
  const scale = React.useRef(new Animated.Value(1)).current

  const to = (toValue: number) =>
    Animated.spring(scale, {
      toValue,
      useNativeDriver: USE_NATIVE_DRIVER,
      speed: 40,
      bounciness: 0,
    }).start()

  return (
    <View className={containerClassName}>
      <Animated.View style={{ flexGrow: 1, transform: [{ scale }] }}>
        <Pressable
          onPressIn={(e) => {
            if (!reduceMotion) to(pressedScale)
            onPressIn?.(e)
          }}
          onPressOut={(e) => {
            to(1)
            onPressOut?.(e)
          }}
          {...props}
        >
          {children}
        </Pressable>
      </Animated.View>
    </View>
  )
}

export { PressableScale }
export type { PressableScaleProps }
