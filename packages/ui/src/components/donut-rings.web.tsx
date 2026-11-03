import { donutArcs, type DonutRingsProps } from './donut-geometry'

/** Web side of DonutRings: inline DOM SVG, so the web bundle skips react-native-svg. */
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
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className={className}
    >
      <circle
        cx={center}
        cy={center}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.08}
        strokeWidth={thickness}
      />
      <g transform={`rotate(-90 ${center} ${center})`}>
        {arcs.map((arc) => (
          <circle
            key={arc.key}
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={arc.color}
            strokeOpacity={arc.dimmed ? 0.3 : 1}
            strokeWidth={thickness}
            strokeLinecap={fullValue !== undefined ? 'round' : undefined}
            strokeDasharray={`${arc.length} ${circumference - arc.length}`}
            strokeDashoffset={-arc.start}
            style={{ transition: 'stroke-opacity 200ms ease' }}
          />
        ))}
      </g>
    </svg>
  )
}
