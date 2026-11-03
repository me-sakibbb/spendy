import type * as React from 'react'
import { View } from 'react-native'

import { cn } from '../lib/utils'
import { DonutRings } from './donut-rings'

type ProgressRingProps = {
  /** 0-100; capped. */
  percent: number
  /** Raw fill color (category data); omit to use the `className` text color. */
  color?: string
  size?: number
  thickness?: number
  /** Text color class for the track tint and a color-less fill, e.g. `text-destructive`. */
  className?: string
  /** Shown in the middle, e.g. an icon. */
  children?: React.ReactNode
}

/** A single-value ring (budget used), sharing the donut's renderers on both platforms. */
function ProgressRing({
  percent,
  color,
  size = 56,
  thickness = 6,
  className,
  children,
}: ProgressRingProps) {
  return (
    <View
      aria-hidden
      className={cn('text-foreground items-center justify-center', className)}
      style={{ width: size, height: size }}
    >
      <DonutRings
        segments={[
          {
            key: 'value',
            value: Math.min(100, Math.max(0, percent)),
            color: color ?? 'currentColor',
          },
        ]}
        fullValue={100}
        size={size}
        thickness={thickness}
        className={className}
      />
      <View className="absolute inset-0 items-center justify-center">{children}</View>
    </View>
  )
}

export { ProgressRing }
export type { ProgressRingProps }
