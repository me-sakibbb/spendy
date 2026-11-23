import {
  dayRange,
  formatDayHeading,
  monthRange,
  parseAmount,
  FIAT_CURRENCIES,
  ACTIVITY_FILTER_KIND_LABELS,
  ACTIVITY_KIND_LEDGER_KINDS,
  formatMoney,
  type ActivityFilterKind,
  type DayKey,
} from '@spendy/core'
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'

import type { Tag, TransactionFilter } from '../../data/ledger'
import { useAccounts } from '../accounts/hooks'
import { useCategories, withSubcategories } from '../categories/hooks'
import { useSelectedMonth } from '../month/hooks'
import { useDebounced } from '../tags/hooks'

/** What the user picked on Activity and its filters screen (F9). */
export type ActivityFilterState = {
  search: string
  kinds: ActivityFilterKind[]
  accountIds: string[]
  categoryIds: string[]
  tags: Tag[]
  /** Typed BDT amounts; empty = no bound. */
  minAmount: string
  maxAmount: string
  /** Replaces the selected month while set. */
  range: { from: DayKey; to: DayKey } | null
}

const EMPTY: ActivityFilterState = {
  search: '',
  kinds: [],
  accountIds: [],
  categoryIds: [],
  tags: [],
  minAmount: '',
  maxAmount: '',
  range: null,
}

type ActivityFiltersApi = {
  state: ActivityFilterState
  set: <K extends keyof ActivityFilterState>(key: K, value: ActivityFilterState[K]) => void
  toggle: (key: 'kinds' | 'accountIds' | 'categoryIds', id: string) => void
  toggleTag: (tag: Tag) => void
  /** Clears everything except the search text. */
  reset: () => void
}

const ActivityFiltersContext = createContext<ActivityFiltersApi | null>(null)

/** Activity filters live above the routes so the filters screen and Activity share them. */
export function ActivityFiltersProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ActivityFilterState>(EMPTY)

  const api = useMemo<ActivityFiltersApi>(
    () => ({
      state,
      set: (key, value) => setState((s) => ({ ...s, [key]: value })),
      toggle: (key, id) =>
        setState((s) => {
          const list = s[key] as string[]
          return {
            ...s,
            [key]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id],
          }
        }),
      toggleTag: (tag) =>
        setState((s) => ({
          ...s,
          tags: s.tags.some((t) => t.id === tag.id)
            ? s.tags.filter((t) => t.id !== tag.id)
            : [...s.tags, tag],
        })),
      reset: () => setState((s) => ({ ...EMPTY, search: s.search })),
    }),
    [state],
  )

  return <ActivityFiltersContext.Provider value={api}>{children}</ActivityFiltersContext.Provider>
}

export function useActivityFilters() {
  const value = useContext(ActivityFiltersContext)
  if (!value) throw new Error('useActivityFilters must be used inside <SpendyProvider>')
  return value
}

const BDT_SCALE = FIAT_CURRENCIES.BDT.scale

/** Typed BDT bound -> poisha; undefined when empty or not a valid amount. */
function toBound(input: string) {
  const value = input.trim() ? parseAmount(input, BDT_SCALE) : null
  return value ?? undefined
}

export type FilterChip = { key: string; label: string; onRemove: () => void }

/**
 * The filter sent to the server (selected month or custom range, subcategories expanded,
 * BDT bounds in poisha, debounced search) and the active filters as removable chips.
 */
export function useActivityQuery() {
  const { state, set, toggle, toggleTag } = useActivityFilters()
  const { month } = useSelectedMonth()
  const categories = useCategories().data
  const accounts = useAccounts().data
  const search = useDebounced(state.search.trim(), 300)

  const filter = useMemo<TransactionFilter>(() => {
    const { start, end } = state.range
      ? dayRange(state.range.from, state.range.to)
      : monthRange(month)
    return {
      start,
      end,
      kinds: state.kinds.flatMap((kind) => ACTIVITY_KIND_LEDGER_KINDS[kind]),
      categoryIds: withSubcategories(categories, state.categoryIds),
      accountIds: state.accountIds,
      tagIds: state.tags.map((t) => t.id),
      minBase: toBound(state.minAmount),
      maxBase: toBound(state.maxAmount),
      search,
    }
  }, [state, month, categories, search])

  const chips = useMemo<FilterChip[]>(() => {
    const result: FilterChip[] = []
    if (state.range) {
      const { from, to } = state.range
      result.push({
        key: 'range',
        label:
          from === to
            ? formatDayHeading(from)
            : `${formatDayHeading(from)} – ${formatDayHeading(to)}`,
        onRemove: () => set('range', null),
      })
    }
    for (const kind of state.kinds) {
      result.push({
        key: `kind:${kind}`,
        label: ACTIVITY_FILTER_KIND_LABELS[kind],
        onRemove: () => toggle('kinds', kind),
      })
    }
    for (const id of state.accountIds) {
      const name = accounts?.find((a) => a.id === id)?.name ?? 'Account'
      result.push({ key: `account:${id}`, label: name, onRemove: () => toggle('accountIds', id) })
    }
    for (const id of state.categoryIds) {
      const name = categories?.byId.get(id)?.name ?? 'Category'
      result.push({ key: `category:${id}`, label: name, onRemove: () => toggle('categoryIds', id) })
    }
    for (const tag of state.tags) {
      result.push({ key: `tag:${tag.id}`, label: `#${tag.name}`, onRemove: () => toggleTag(tag) })
    }
    const min = toBound(state.minAmount)
    const max = toBound(state.maxAmount)
    if (min !== undefined || max !== undefined) {
      const fmt = (v: bigint) => formatMoney(v, 'BDT', BDT_SCALE)
      result.push({
        key: 'amount',
        label:
          min !== undefined && max !== undefined
            ? `${fmt(min)} – ${fmt(max)}`
            : min !== undefined
              ? `≥ ${fmt(min)}`
              : `≤ ${fmt(max ?? 0n)}`,
        onRemove: () => {
          set('minAmount', '')
          set('maxAmount', '')
        },
      })
    }
    return result
  }, [state, accounts, categories, set, toggle, toggleTag])

  return { filter, chips, rangeActive: state.range !== null }
}
