import {
  compareOtherLast,
  ENTRY_KIND_LABELS,
  fallbackCategory,
  isOtherLabel,
  MIN_CATEGORIZE_NOTE_LENGTH,
  moveId,
  normalizeCategorizeNote,
  type CategorizeResponse,
  type EntryKind,
} from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'

import type { Category } from '../../data/ledger'
import { useRouteParam } from '../../lib/navigation'
import { queryKeys } from '../../lib/query-keys'
import { useLedger, useServices } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useProfile } from '../profile/hooks'
import { useDebounced } from '../tags/hooks'

export type CategoryGroup = { parent: Category; children: Category[] }

export type Categories = {
  all: Category[]
  byId: Map<string, Category>
  /** Live (unarchived) top-level categories of a kind with their live subcategories. */
  groups: Record<EntryKind, CategoryGroup[]>
}

function toCategories(rows: Category[]): Categories {
  // Sorted here too, so optimistic reorders show before the refetch. "Other(s)" always stays last.
  const all = [...rows].sort(
    (a, b) => compareOtherLast(a, b) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  )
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

/** Invalidates the categories list (and cached AI picks) after a write. */
export function useInvalidateCategories() {
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.categories(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.aiCategoryAll(userId) }),
    ])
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
    const movable = siblings.filter((c) => !isOtherLabel(c.name, c.systemKey))
    const ids = moveId(
      movable.map((c) => c.id),
      id,
      offset,
    )
    if (ids) mutation.mutate(ids)
  }

  const moveParentMutation = useMutation({
    mutationFn: ({ id, parentId }: { id: string; parentId: string | null }) =>
      ledger.moveCategoryParent(id, parentId),
    onMutate: async ({ id, parentId }) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<Category[]>(key)
      queryClient.setQueryData<Category[]>(key, (rows) => {
        if (!rows) return rows
        const newParent = parentId ? rows.find((r) => r.id === parentId) : undefined
        const maxSort = rows
          .filter((r) => r.parentId === parentId)
          .reduce((m, r) => Math.max(m, r.sortOrder), 0)
        return rows.map((c) =>
          c.id === id
            ? {
                ...c,
                parentId,
                color: newParent ? newParent.color : c.color,
                sortOrder: maxSort + 10,
              }
            : c,
        )
      })
      return { previous }
    },
    onError: (_error, _vars, context) => queryClient.setQueryData(key, context?.previous),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  })

  return {
    isReordering,
    start: () => setReordering(true),
    done: () => setReordering(false),
    moveUp: (siblings: readonly Category[], id: string) => move(siblings, id, -1),
    moveDown: (siblings: readonly Category[], id: string) => move(siblings, id, 1),
    moveParent: (id: string, parentId: string | null) =>
      moveParentMutation.mutate({ id, parentId }),
    isMovingParent: moveParentMutation.isPending,
    error: mutation.error
      ? errorMessage(mutation.error)
      : moveParentMutation.error
        ? errorMessage(moveParentMutation.error)
        : null,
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

const AUTO_CATEGORY_DEBOUNCE_MS = 600
const AUTO_CATEGORY_STALE_MS = 10 * 60_000

export type AutoCategoryStatus =
  'idle' | 'detecting' | 'ai' | 'disabled' | 'limited' | 'unavailable' | 'fallback'

async function requestAiCategory({
  apiUrl,
  token,
  note,
  kind,
}: {
  apiUrl: string
  token: string
  note: string
  kind: EntryKind
}): Promise<CategorizeResponse> {
  try {
    const response = await fetch(`${apiUrl}/api/ai/categorize`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ note, kind }),
    })
    if (!response.ok) return { status: 'unavailable' }
    return (await response.json()) as CategorizeResponse
  } catch {
    return { status: 'unavailable' }
  }
}

/**
 * Auto category for a note (F15): calls `POST /api/ai/categorize` live after a ~600 ms pause
 * and exposes `resolveNow` so tapping Save immediately still waits for AI. Falls back to the
 * kind's "Other" category whenever cloud AI is off, offline, rate-limited or unavailable.
 */
export function useAutoCategory(note: string, kind: EntryKind, enabled = true) {
  const { apiUrl = '' } = useServices()
  const { session } = useSession()
  const userId = session?.user.id
  const token = session?.access_token
  const queryClient = useQueryClient()
  const categories = useCategories()
  const profile = useProfile()
  const cloudAi = profile.data?.cloud_ai_enabled ?? false

  const normalized = normalizeCategorizeNote(note)
  const debounced = useDebounced(normalized, AUTO_CATEGORY_DEBOUNCE_MS)
  const hasEnoughText = normalized.length >= MIN_CATEGORIZE_NOTE_LENGTH
  const canCallAi = Boolean(token) && cloudAi && enabled
  const readyToFetch = canCallAi && debounced.length >= MIN_CATEGORIZE_NOTE_LENGTH

  const query = useQuery({
    queryKey: queryKeys.aiCategory(userId, kind, debounced),
    enabled: readyToFetch,
    staleTime: (q) => (q.state.data?.status === 'ok' ? AUTO_CATEGORY_STALE_MS : 0),
    retry: false,
    queryFn: () => requestAiCategory({ apiUrl, token: token ?? '', note: debounced, kind }),
  })

  const fallbackId = useMemo(
    () => (categories.data ? (fallbackCategory(categories.data.all, kind)?.id ?? null) : null),
    [categories.data, kind],
  )

  const resolveValidId = useCallback(
    (candidateId: string, targetKind: EntryKind): string | null => {
      const cat = categories.data?.byId.get(candidateId)
      return cat && !cat.archived && cat.kind === targetKind ? cat.id : null
    },
    [categories.data],
  )

  const isWaitingDebounce = canCallAi && hasEnoughText && normalized !== debounced
  const isDetecting = isWaitingDebounce || (readyToFetch && query.isFetching)

  const resolved = useMemo((): { categoryId: string | null; status: AutoCategoryStatus } => {
    if (!categories.data) return { categoryId: null, status: 'idle' }
    if (!enabled) return { categoryId: fallbackId, status: 'idle' }
    if (profile.data && !cloudAi) return { categoryId: fallbackId, status: 'disabled' }
    if (!hasEnoughText) return { categoryId: fallbackId, status: 'idle' }
    if (isDetecting) return { categoryId: fallbackId, status: 'detecting' }

    if (normalized === debounced && query.data) {
      if (query.data.status === 'ok') {
        const valid = resolveValidId(query.data.categoryId, kind)
        if (valid) return { categoryId: valid, status: 'ai' }
        return { categoryId: fallbackId, status: 'fallback' }
      }
      return { categoryId: fallbackId, status: query.data.status }
    }
    return { categoryId: fallbackId, status: 'fallback' }
  }, [
    categories.data,
    enabled,
    profile.data,
    cloudAi,
    hasEnoughText,
    isDetecting,
    normalized,
    debounced,
    query.data,
    resolveValidId,
    kind,
    fallbackId,
  ])

  /** Resolves the AI category right now (reusing cache or in-flight request if present). */
  const resolveNow = useCallback(
    async (targetNote: string, targetKind: EntryKind): Promise<string | null> => {
      const targetFallback = categories.data
        ? (fallbackCategory(categories.data.all, targetKind)?.id ?? null)
        : null
      const clean = normalizeCategorizeNote(targetNote)
      if (!token || !cloudAi || clean.length < MIN_CATEGORIZE_NOTE_LENGTH) {
        return targetFallback
      }
      try {
        const key = queryKeys.aiCategory(userId, targetKind, clean)
        const cached = queryClient.getQueryData<CategorizeResponse>(key)
        const data = await queryClient.fetchQuery({
          queryKey: key,
          staleTime: cached?.status === 'ok' ? AUTO_CATEGORY_STALE_MS : 0,
          queryFn: () => requestAiCategory({ apiUrl, token, note: clean, kind: targetKind }),
        })
        if (data.status === 'ok') {
          return resolveValidId(data.categoryId, targetKind) ?? targetFallback
        }
        return targetFallback
      } catch {
        return targetFallback
      }
    },
    [categories.data, token, cloudAi, queryClient, userId, apiUrl, resolveValidId],
  )

  return {
    categoryId: resolved.categoryId,
    status: resolved.status,
    isDetecting,
    resolveNow,
  }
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

/** Associates (or clears) a default account for a category, updating cache optimistically. */
export function useSetCategoryDefaultAccount() {
  const ledger = useLedger()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const key = queryKeys.categories(userId)

  return useMutation({
    mutationFn: ({ categoryId, accountId }: { categoryId: string; accountId: string | null }) =>
      ledger.setCategoryDefaultAccount(categoryId, accountId),
    onMutate: async ({ categoryId, accountId }) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<Category[]>(key)
      queryClient.setQueryData<Category[]>(key, (rows) =>
        rows?.map((c) => (c.id === categoryId ? { ...c, defaultAccountId: accountId } : c)),
      )
      return { previous }
    },
    onError: (_error, _vars, context) => queryClient.setQueryData(key, context?.previous),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  })
}
