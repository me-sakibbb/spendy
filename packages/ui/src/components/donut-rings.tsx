import { cssInterop } from 'nativewind'
import Svg, { Circle, G } from 'react-native-svg'

import { cn } from '../lib/utils'
import { donutArcs, type DonutRingsProps } from './donut-geometry'

// `text-*` classes set the Svg's color, which the track's currentColor stroke reads.
cssInterop(Svg, { className: { target: 'style', nativeStyleToProp: { color: true } } })

/** The donut's rings (react-native-svg). Web uses donut-rings.web.tsx (DOM SVG). */
export function DonutRings({
  segments,
  size,
  thickness,
  activeKey,
  fullValue,
  className,
}: DonutRingsProps) {
  const radius = (size - thickness) / 2
  const center = size / 2
  const { circumference, arcs } = donutArcs(segments, radius, activeKey, fullValue)
  return (
    <Svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={cn('text-foreground', className)}
      accessibilityElementsHidden
    >
      <Circle
        cx={center}
        cy={center}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.08}
        strokeWidth={thickness}
      />
      <G rotation={-90} origin={`${center}, ${center}`}>
        {arcs.map((arc) => (
          <Circle
            key={arc.key}
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={arc.color}
            strokeOpacity={arc.dimmed ? 0.3 : 1}
            strokeWidth={thickness}
            strokeLinecap={fullValue !== undefined ? 'round' : undefined}
            strokeDasharray={[arc.length, circumference - arc.length]}
            strokeDashoffset={-arc.start}
          />
        ))}
      </G>
    </Svg>
  )
}
