import { cssInterop } from 'nativewind'
import Svg, { Circle, Line, Path } from 'react-native-svg'

import { cn } from '../lib/utils'
import { lineChartPaths, type LineChartProps } from './line-chart-geometry'

export type { LineChartPoint, LineChartProps } from './line-chart-geometry'

cssInterop(Svg, { className: { target: 'style', nativeStyleToProp: { color: true } } })

const VIEW_WIDTH = 320
const PAD_Y = 12

/** Smooth area/line chart (react-native-svg). Web uses line-chart.web.tsx (DOM SVG). */
export function LineChart({
  points,
  activeIndex,
  height = 132,
  showDots,
  className,
}: LineChartProps) {
  const { coords, linePath, areaPath } = lineChartPaths(points, VIEW_WIDTH, height)
  if (coords.length === 0) return null

  const renderAllDots = showDots ?? points.length <= 15
  const activeCoord =
    activeIndex !== undefined && activeIndex >= 0 && activeIndex < coords.length
      ? coords[activeIndex]
      : undefined

  return (
    <Svg
      width="100%"
      height={height}
      viewBox={`0 0 ${VIEW_WIDTH} ${height}`}
      className={cn('text-primary', className)}
      accessibilityElementsHidden
    >
      {areaPath ? <Path d={areaPath} fill="currentColor" fillOpacity={0.14} /> : null}
      {activeCoord ? (
        <Line
          x1={activeCoord.x}
          x2={activeCoord.x}
          y1={PAD_Y}
          y2={height - PAD_Y}
          stroke="currentColor"
          strokeOpacity={0.28}
          strokeWidth={1}
          strokeDasharray={[3, 3]}
        />
      ) : null}
      {linePath ? (
        <Path
          d={linePath}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
      {coords.map((c, i) => {
        const isActive = i === activeIndex
        if (!renderAllDots && !isActive) return null
        return (
          <Circle
            key={c.key}
            cx={c.x}
            cy={c.y}
            r={isActive ? 4.5 : 2.5}
            fill="currentColor"
            fillOpacity={isActive ? 1 : 0.75}
          />
        )
      })}
    </Svg>
  )
}
