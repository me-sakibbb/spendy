import { noteKeywords, suggestCategory, type EntryKind } from '@spendy/core'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import type { Category } from '../../data/ledger'
import { queryKeys } from '../../lib/query-keys'
import { useLedger } from '../../provider/services'
import { useSession } from '../auth/session'
import { useDebounced } from '../tags/hooks'

export type CategoryGroup = { parent: Category; children: Category[] }

export type Categories = {
  all: Category[]
  byId: Map<string, Category>
  /** Live (unarchived) top-level categories of a kind with their live subcategories. */
  groups: Record<EntryKind, CategoryGroup[]>
}

function toCategories(all: Category[]): Categories {
  const byId = new Map(all.map((c) => [c.id, c]))
  const live = all.filter((c) => !c.archived)
  const groups: Record<EntryKind, CategoryGroup[]> = { expense: [], income: [] }
  for (const parent of live) {
    if (parent.parentId) continue
    groups[parent.kind].push({
      parent,
      children: live.filter((c) => c.parentId === parent.id),
    })
  }
  return { all, byId, groups }
}

/** The user's categories (F13), one small list cached whole and shared by every screen. */
export function useCategories() {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.categories(userId),
    enabled: Boolean(userId),
    staleTime: 5 * 60_000,
    queryFn: () => ledger.listCategories(),
    select: toCategories,
  })
}

/** Ids plus their subcategories, so filtering by a parent includes its children. */
export function withSubcategories(categories: Categories | undefined, ids: string[]) {
  if (!categories || ids.length === 0) return ids
  const selected = new Set(ids)
  return categories.all
    .filter((c) => selected.has(c.id) || (c.parentId !== null && selected.has(c.parentId)))
    .map((c) => c.id)
}

/**
 * Auto category for a note (F15, on-device): learned rules for the note's keywords (looked up on
 * the server, debounced), then names and built-in keywords, else the kind's "Other".
 */
export function useAutoCategory(note: string, kind: EntryKind) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id
  const categories = useCategories()
  const keywords = useDebounced(noteKeywords(note).join(' '))
  const patterns = useMemo(() => (keywords ? keywords.split(' ') : []), [keywords])

  const rules = useQuery({
    queryKey: queryKeys.categoryRules(userId, patterns),
    enabled: Boolean(userId) && patterns.length > 0,
    placeholderData: keepPreviousData,
    queryFn: () => ledger.findCategoryRules(patterns),
  })

  return useMemo(
    () =>
      categories.data
        ? suggestCategory({
            note,
            kind,
            categories: categories.data.all,
            rules: patterns.length > 0 ? (rules.data ?? []) : [],
          })
        : null,
    [categories.data, note, kind, patterns.length, rules.data],
  )
}
