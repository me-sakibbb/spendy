import {
  ENTRY_KIND_LABELS,
  moveId,
  noteKeywords,
  suggestCategory,
  type EntryKind,
} from '@spendy/core'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import type { Category } from '../../data/ledger'
import { useRouteParam } from '../../lib/navigation'
import { queryKeys } from '../../lib/query-keys'
import { useLedger } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useDebounced } from '../tags/hooks'

export type CategoryGroup = { parent: Category; children: Category[] }

export type Categories = {
  all: Category[]
  byId: Map<string, Category>
  /** Live (unarchived) top-level categories of a kind with their live subcategories. */
  groups: Record<EntryKind, CategoryGroup[]>
}

function toCategories(rows: Category[]): Categories {
  // Sorted here too, so optimistic reorders show before the refetch.
  const all = [...rows].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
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

/** Invalidates the categories list after a write. */
export function useInvalidateCategories() {
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.categories(userId) })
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
 * Which parents show their subcategories (F14: collapsed by default). `openId` is a parent
 * that stays open regardless, e.g. the parent of the picked category.
 */
export function useExpandedCategories(openId?: string | null) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  return {
    isExpanded: (id: string) => id === openId || expanded.has(id),
    toggle: (id: string) =>
      setExpanded((current) => {
        const next = new Set(current)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      }),
  }
}

/** The category named by the route's `id` (any state, archived included). */
export function useRouteCategory() {
  const id = useRouteParam('id')
  const categories = useCategories()
  const category = id ? categories.data?.byId.get(id) : undefined
  return {
    category,
    parent: category?.parentId ? categories.data?.byId.get(category.parentId) : undefined,
    /** Live subcategories (top-level categories only). */
    children: category
      ? (categories.data?.groups[category.kind].find((g) => g.parent.id === category.id)
          ?.children ?? [])
      : [],
    isPending: categories.isPending,
    isError: categories.isError,
  }
}

export type ArchivedCategory = { category: Category; subtitle: string }

/**
 * Archived categories that can be restored on their own: archived top-level ones (their
 * subcategories come back with them) and archived subcategories of a live parent.
 */
export function useArchivedCategories() {
  const categories = useCategories()
  const items = useMemo(() => {
    const data = categories.data
    if (!data) return []
    return data.all
      .filter((c) => c.archived && !(c.parentId && data.byId.get(c.parentId)?.archived))
      .map((category): ArchivedCategory => {
        const parent = category.parentId ? data.byId.get(category.parentId) : undefined
        return {
          category,
          subtitle: parent
            ? `${ENTRY_KIND_LABELS[category.kind]} · in ${parent.name}`
            : ENTRY_KIND_LABELS[category.kind],
        }
      })
  }, [categories.data])
  return {
    items,
    isPending: categories.isPending,
    isError: categories.isError,
    refetch: categories.refetch,
  }
}

/** Reorder mode for the Categories screen (F14): move up/down among siblings, saved right away. */
export function useReorderCategories() {
  const ledger = useLedger()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const key = queryKeys.categories(userId)
  const [isReordering, setReordering] = useState(false)

  const mutation = useMutation({
    mutationFn: (ids: string[]) => ledger.reorderCategories(ids),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<Category[]>(key)
      const order = new Map(ids.map((id, i) => [id, (i + 1) * 10]))
      queryClient.setQueryData<Category[]>(key, (rows) =>
        rows?.map((c) => ({ ...c, sortOrder: order.get(c.id) ?? c.sortOrder })),
      )
      return { previous }
    },
    onError: (_error, _ids, context) => queryClient.setQueryData(key, context?.previous),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  })

  function move(siblings: readonly Category[], id: string, offset: -1 | 1) {
    const ids = moveId(
      siblings.map((c) => c.id),
      id,
      offset,
    )
    if (ids) mutation.mutate(ids)
  }

  return {
    isReordering,
    start: () => setReordering(true),
    done: () => setReordering(false),
    moveUp: (siblings: readonly Category[], id: string) => move(siblings, id, -1),
    moveDown: (siblings: readonly Category[], id: string) => move(siblings, id, 1),
    error: mutation.error ? errorMessage(mutation.error) : null,
  }
}

/**
 * Archive or restore a category (F14). History keeps it; new entries can't pick it. System
 * categories (the fallbacks auto category and fees rely on) can't be archived.
 */
export function useArchiveCategory(category: Category | undefined, liveChildren: number) {
  const ledger = useLedger()
  const invalidate = useInvalidateCategories()
  const [confirming, setConfirming] = useState(false)

  const mutation = useMutation({
    mutationFn: async (archive: boolean) => {
      if (category) await ledger.setCategoryArchived(category.id, archive)
    },
    onSuccess: async () => {
      setConfirming(false)
      await invalidate()
    },
  })

  return {
    canArchive: Boolean(category && !category.systemKey),
    confirming,
    /** Archiving asks first; restoring doesn't. */
    request: () => (category?.archived ? mutation.mutate(false) : setConfirming(true)),
    confirm: () => mutation.mutate(true),
    cancel: () => {
      setConfirming(false)
      mutation.reset()
    },
    message:
      liveChildren > 0
        ? `Its ${liveChildren} ${liveChildren === 1 ? 'subcategory is' : 'subcategories are'} archived too. Past entries keep it, and you can restore it any time.`
        : "It won't be offered for new entries. Past entries keep it, and you can restore it any time.",
    isPending: mutation.isPending,
    error: mutation.error ? errorMessage(mutation.error) : null,
  }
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

/** Categories screen (F14): one kind at a time, collapsed parents, reorder mode. */
export function useCategoriesScreen() {
  const categories = useCategories()
  const archived = useArchivedCategories()
  const [kind, setKind] = useState<EntryKind>('expense')
  return {
    kind,
    setKind,
    groups: categories.data?.groups[kind] ?? [],
    expanded: useExpandedCategories(),
    reorder: useReorderCategories(),
    archivedCount: archived.items.length,
    isPending: categories.isPending,
    isError: categories.isError,
    refetch: () => void categories.refetch(),
  }
}
