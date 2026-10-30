import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query'

import type { TransactionFilter, TransactionPage } from '../../data/ledger'
import { queryKeys } from '../../lib/query-keys'
import { useLedger } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useToast } from '../toast/toast'

/** Refreshes everything a ledger write can change: lists, balances, smart defaults, tags. */
export function useInvalidateLedger() {
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.transactions(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.accounts(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.quickAddDefaults(userId) }),
      queryClient.invalidateQueries({ queryKey: ['tags', userId] }),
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

/**
 * Soft delete with an Undo toast (F9). The row leaves every loaded list right away; Undo
 * restores it with a newer `updated_at`, so last-write-wins keeps the restore.
 */
export function useDeleteTransaction() {
  const ledger = useLedger()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const invalidate = useInvalidateLedger()
  const toast = useToast()
  const listsKey = [...queryKeys.transactions(userId), 'list']

  const restore = useMutation({
    mutationFn: (id: string) => ledger.restoreTransaction(id, new Date().toISOString()),
    onError: (error) => toast.show({ message: errorMessage(error) }),
    onSettled: invalidate,
  })

  const remove = useMutation({
    mutationFn: (id: string) => ledger.deleteTransaction(id, new Date().toISOString()),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: listsKey })
      queryClient.setQueriesData<InfiniteData<TransactionPage>>({ queryKey: listsKey }, (data) =>
        data
          ? {
              ...data,
              pages: data.pages.map((page) => ({
                ...page,
                items: page.items.filter((t) => t.id !== id),
              })),
            }
          : data,
      )
    },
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
