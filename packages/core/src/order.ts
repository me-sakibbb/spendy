/**
 * Moves `id` one place up (-1) or down (1) in an ordered id list, for reorder controls.
 * Returns null when `id` is missing or already at that end.
 */
export function moveId(ids: readonly string[], id: string, offset: -1 | 1): string[] | null {
  const from = ids.indexOf(id)
  const to = from + offset
  if (from < 0 || to < 0 || to >= ids.length) return null
  const next = [...ids]
  ;[next[from], next[to]] = [next[to] as string, next[from] as string]
  return next
}
