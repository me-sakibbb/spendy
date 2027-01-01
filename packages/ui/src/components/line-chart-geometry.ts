export type LineChartPoint = {
  key: string
  value: number
}

export type LineChartProps = {
  points: readonly LineChartPoint[]
  activeIndex?: number
  height?: number
  showDots?: boolean
  className?: string
}

export type ChartCoord = {
  key: string
  x: number
  y: number
}

/** Computes SVG coordinates, polyline path and closed area path for a numeric series. */
export function lineChartPaths(
  points: readonly LineChartPoint[],
  width: number,
  height: number,
  padX = 8,
  padY = 12,
): { coords: ChartCoord[]; linePath: string; areaPath: string } {
  if (points.length === 0) {
    return { coords: [], linePath: '', areaPath: '' }
  }

  let min = points[0]!.value
  let max = points[0]!.value
  for (const p of points) {
    if (p.value < min) min = p.value
    if (p.value > max) max = p.value
  }
  const span = max - min
  const usableW = Math.max(1, width - padX * 2)
  const usableH = Math.max(1, height - padY * 2)
  const bottomY = height - padY

  const coords: ChartCoord[] = points.map((p, i) => {
    const x = points.length === 1 ? width / 2 : padX + (i / (points.length - 1)) * usableW
    const y = span === 0 ? height / 2 : bottomY - ((p.value - min) / span) * usableH
    return { key: p.key, x, y }
  })

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ')

  const first = coords[0]!
  const last = coords.at(-1)!
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${bottomY.toFixed(1)} L ${first.x.toFixed(1)} ${bottomY.toFixed(1)} Z`

  return { coords, linePath, areaPath }
}
