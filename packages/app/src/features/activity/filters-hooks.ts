import {
  amountInputSchema,
  dayKey,
  dayStart,
  ACTIVITY_FILTER_KIND_LABELS,
  ACTIVITY_FILTER_KINDS,
  formatDayHeading,
  monthRange,
  parseAmount,
  FIAT_CURRENCIES,
  type DayKey,
} from '@spendy/core'
import { useMemo } from 'react'

import { useAccounts } from '../accounts/hooks'
import { useCategories } from '../categories/hooks'
import { useSelectedMonth } from '../month/hooks'
import { useTagSearch } from '../tags/hooks'
import { useActivityFilters } from './filters'

const TAG_PICKER_LIMIT = 20

function amountError(input: string) {
  if (!input.trim()) return undefined
  if (!amountInputSchema.safeParse(input).success) return 'Enter an amount like 1250.50'
  return parseAmount(input, FIAT_CURRENCIES.BDT.scale) === null
    ? 'Use at most 2 decimal places'
    : undefined
}

/** The Activity filters screen (F9): options to pick from plus the shared filter state. */
export function useFilterEditor(tagQuery: string) {
  const filters = useActivityFilters()
  const { state } = filters
  const { month } = useSelectedMonth()
  const accounts = useAccounts()
  const categories = useCategories()
  const tags = useTagSearch(tagQuery, TAG_PICKER_LIMIT)

  const range = useMemo(() => {
    if (!state.range) return null
    return {
      from: dayStart(state.range.from),
      to: dayStart(state.range.to),
      fromLabel: formatDayHeading(state.range.from),
      toLabel: formatDayHeading(state.range.to),
    }
  }, [state.range])

  function setRangeEnd(end: 'from' | 'to', date: Date) {
    const current = state.range
    if (!current) return
    const day = dayKey(date)
    const next = { ...current, [end]: day }
    // Keep from <= to by moving the other end along.
    if (next.from > next.to) {
      if (end === 'from') next.to = day
      else next.from = day
    }
    filters.set('range', next)
  }

  const selectedTagIds = new Set(state.tags.map((t) => t.id))

  return {
    state,
    kindOptions: ACTIVITY_FILTER_KINDS.map((kind) => ({
      kind,
      label: ACTIVITY_FILTER_KIND_LABELS[kind],
    })),
    toggleKind: (kind: string) => filters.toggle('kinds', kind),
    accounts: accounts.data ?? [],
    toggleAccount: (id: string) => filters.toggle('accountIds', id),
    categoryGroups: categories.data?.groups ?? { expense: [], income: [] },
    toggleCategory: (id: string) => filters.toggle('categoryIds', id),
    // Picked tags first, then matches for the search that aren't picked yet.
    tagOptions: [...state.tags, ...(tags.data ?? []).filter((t) => !selectedTagIds.has(t.id))],
    isTagSelected: (id: string) => selectedTagIds.has(id),
    toggleTag: filters.toggleTag,
    range,
    /** Starts a custom range on the selected month (through today for the current month). */
    enableRange: () => {
      const { start, end } = monthRange(month)
      const lastDay = dayKey(new Date(Math.min(Date.now(), Date.parse(end) - 1)))
      filters.set('range', { from: dayKey(start), to: lastDay as DayKey })
    },
    clearRange: () => filters.set('range', null),
    setRangeFrom: (date: Date) => setRangeEnd('from', date),
    setRangeTo: (date: Date) => setRangeEnd('to', date),
    today: new Date(),
    setMinAmount: (value: string) => filters.set('minAmount', value),
    setMaxAmount: (value: string) => filters.set('maxAmount', value),
    minAmountError: amountError(state.minAmount),
    maxAmountError: amountError(state.maxAmount),
    reset: filters.reset,
  }
}
