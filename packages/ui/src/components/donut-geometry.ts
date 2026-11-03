/**
 * One donut slice: a weight (any unit, e.g. basis points) and a raw color (category data), or
 * 'currentColor' to follow the ring's text color class.
 */
export type DonutSegment = { key: string; value: number; color: string }

export type DonutArc = {
  key: string
  color: string
  /** Visible stroke length along the circle. */
  length: number
  /** Distance from the top (12 o'clock), clockwise. */
  start: number
  dimmed: boolean
}

/** Gap between slices along the ring, in px. */
const GAP = 2.5

/**
 * Stroke arcs for a ring of radius `radius`, starting at 12 o'clock. Slices too thin to show
 * a gap stay whole so a tiny category is still visible as a sliver.
 */
export function donutArcs(
  segments: readonly DonutSegment[],
  radius: number,
  activeKey: string | null | undefined,
  /** The full circle's value; defaults to the segments' sum (a closed ring). */
  fullValue?: number,
): { circumference: number; arcs: DonutArc[] } {
  const circumference = 2 * Math.PI * radius
  const total = fullValue ?? segments.reduce((sum, s) => sum + Math.max(0, s.value), 0)
  if (total <= 0) return { circumference, arcs: [] }
  const gap = segments.length > 1 ? GAP : 0
  let start = 0
  const arcs = segments.map((s) => {
    const full = (Math.min(Math.max(0, s.value), total) / total) * circumference
    const length = full > gap * 2 ? full - gap : Math.max(full, s.value > 0 ? 0.75 : 0)
    const arc = {
      key: s.key,
      color: s.color,
      length,
      start,
      dimmed: activeKey != null && activeKey !== s.key,
    }
    start += full
    return arc
  })
  // A zero-length arc would still draw a dot with round caps.
  return { circumference, arcs: arcs.filter((a) => a.length > 0) }
}

export type DonutRingsProps = {
  segments: readonly DonutSegment[]
  size: number
  thickness: number
  activeKey?: string | null
  /** The full circle's value (progress rings); defaults to the segments' sum. */
  fullValue?: number
  /** Text color class: sets currentColor for the track and 'currentColor' segments. */
  className?: string
}
