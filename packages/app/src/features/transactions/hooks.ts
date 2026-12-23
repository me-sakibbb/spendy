import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query'

import { compareOtherLast, type EntryKind } from '@spendy/core'

import type {
  Category,
  LedgerTransaction,
  QuickAddDefaults,
  TransactionFilter,
  TransactionPage,
} from '../../data/ledger'
import { queryKeys } from '../../lib/query-keys'
import { useLedger } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import type { Categories } from '../categories/hooks'
import { useToast } from '../toast/toast'

/**
 * Refreshes everything a ledger write can change: lists, balances, smart defaults, tags and
 * budget spending.
 */
export function useInvalidateLedger() {
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.transactions(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.accounts(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.quickAddDefaults(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.categoryRecentAccounts(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.noteAccountHistory(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.transferPairs(userId) }),
      queryClient.invalidateQueries({ queryKey: ['tags', userId] }),
      queryClient.invalidateQueries({ queryKey: queryKeys.budgetsAll(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.loans(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.contacts(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.recurringRules(userId) }),
    ])
}

/** Filtered transactions, newest first, paged on the server by keyset (F9). */
export function useTransactionList(filter: TransactionFilter) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useInfiniteQuery({
    queryKey: queryKeys.transactionList(userId, filter),
    enabled: Boolean(userId),
    initialPageParam: null as TransactionPage['next'],
    queryFn: ({ pageParam }) => ledger.listTransactions(filter, pageParam),
    getNextPageParam: (last) => last.next,
  })
}

/** One transaction by id, for the edit screen. */
export function useTransaction(id: string | undefined) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.transaction(userId, id),
    enabled: Boolean(userId && id),
    queryFn: () => ledger.getTransaction(id ?? ''),
  })
}

/** Live `fee` leg linked to a transaction group (for editing an expense's fee). */
export function useGroupFee(groupId: string | null | undefined) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.groupFee(userId, groupId ?? undefined),
    enabled: Boolean(userId && groupId),
    queryFn: () => ledger.getGroupFee(groupId ?? ''),
  })
}

/** Last used account and recent categories for quick add (F8), from the ledger. */
export function useQuickAddDefaults() {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.quickAddDefaults(userId),
    enabled: Boolean(userId),
    queryFn: () => ledger.quickAddDefaults(),
  })
}

/** Most recently used active liquid account per category, for auto-selecting accounts. */
export function useCategoryRecentAccounts() {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.categoryRecentAccounts(userId),
    enabled: Boolean(userId),
    staleTime: 60_000,
    queryFn: () => ledger.listCategoryRecentAccounts(),
    select: (rows) =>
      new Map(rows.map((r) => [r.categoryId, { accountId: r.accountId, usedAt: r.usedAt }])),
  })
}

/** Recent expense/income notes and their accounts for title-based account prediction (F8). */
export function useNoteAccountHistory() {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.noteAccountHistory(userId),
    enabled: Boolean(userId),
    staleTime: 60_000,
    queryFn: () => ledger.listNoteAccountHistory(500),
  })
}

/**
 * Optimistically drops matching rows from every loaded transaction list, for deletes that
 * should feel instant; the following invalidation brings the server's truth back.
 */
export function useRemoveFromLists() {
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id

  return async (matches: (t: LedgerTransaction) => boolean) => {
    const listsKey = [...queryKeys.transactions(userId), 'list']
    await queryClient.cancelQueries({ queryKey: listsKey })
    queryClient.setQueriesData<InfiniteData<TransactionPage>>({ queryKey: listsKey }, (data) =>
      data
        ? {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.filter((t) => !matches(t)),
            })),
          }
        : data,
    )
  }
}

/**
 * Soft delete with an Undo toast (F9). The row leaves every loaded list right away; Undo
 * restores it with a newer `updated_at`, so last-write-wins keeps the restore.
 */
export function useDeleteTransaction() {
  const ledger = useLedger()
  const invalidate = useInvalidateLedger()
  const removeFromLists = useRemoveFromLists()
  const toast = useToast()

  const restore = useMutation({
    mutationFn: (id: string) => ledger.restoreTransaction(id, new Date().toISOString()),
    onError: (error) => toast.show({ message: errorMessage(error) }),
    onSettled: invalidate,
  })

  const remove = useMutation({
    mutationFn: (id: string) => ledger.deleteTransaction(id, new Date().toISOString()),
    onMutate: (id) => removeFromLists((t) => t.id === id || t.groupId === id),
    onSuccess: (_deleted, id) =>
      toast.show({
        message: 'Transaction deleted',
        actionLabel: 'Undo',
        onAction: () => restore.mutate(id),
      }),
    onError: (error) => toast.show({ message: errorMessage(error) }),
    onSettled: invalidate,
  })

  return { remove: remove.mutateAsync, isPending: remove.isPending }
}

/**
 * Most recently used categories of a kind that are still live, else the top-level ones, for
 * quick add's chips and Home's quick log (F8).
 */
export function quickCategories(
  categories: Categories | undefined,
  defaults: QuickAddDefaults | undefined,
  kind: EntryKind,
  count: number,
): Category[] {
  const groups = categories?.groups[kind] ?? []
  const liveById = new Map(groups.flatMap((g) => [g.parent, ...g.children]).map((c) => [c.id, c]))
  const recent = (defaults?.recentCategoryIds[kind] ?? [])
    .map((id) => liveById.get(id))
    .filter((c): c is Category => Boolean(c))
  return (recent.length > 0 ? recent : groups.map((g) => g.parent))
    .slice(0, count)
    .sort((a, b) => compareOtherLast(a, b))
}
