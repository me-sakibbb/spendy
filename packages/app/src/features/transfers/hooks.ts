import { useMutation, useQuery } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query-keys'
import { useLedger } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useToast } from '../toast/toast'
import { useInvalidateLedger, useRemoveFromLists } from '../transactions/hooks'

/** Active transfer fee presets from the admin catalog (F17); changes rarely. */
export function useFeePresets() {
  const ledger = useLedger()

  return useQuery({
    queryKey: queryKeys.feePresets,
    staleTime: 60 * 60_000,
    queryFn: () => ledger.listFeePresets(),
  })
}

/** One transfer's legs by group id, for the edit screen. */
export function useTransfer(groupId: string | null | undefined) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.transfer(userId, groupId ?? undefined),
    enabled: Boolean(userId && groupId),
    queryFn: () => ledger.getTransfer(groupId ?? ''),
  })
}

/** Recent completed transfer pairs (out -> in), for low-balance top-up suggestions. */
export function useTransferPairs() {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.transferPairs(userId),
    enabled: Boolean(userId),
    staleTime: 60_000,
    queryFn: () => ledger.listTransferPairs(500),
  })
}

/**
 * Deletes a whole transfer (out, in and fee legs) with an Undo toast (F16). Its rows leave
 * every loaded list right away; Undo restores exactly the legs that were deleted.
 */
export function useDeleteTransfer() {
  const ledger = useLedger()
  const invalidate = useInvalidateLedger()
  const removeFromLists = useRemoveFromLists()
  const toast = useToast()

  const restore = useMutation({
    mutationFn: (groupId: string) => ledger.restoreTransfer(groupId, new Date().toISOString()),
    onError: (error) => toast.show({ message: errorMessage(error) }),
    onSettled: invalidate,
  })

  const remove = useMutation({
    mutationFn: (groupId: string) => ledger.deleteTransfer(groupId, new Date().toISOString()),
    onMutate: (groupId) => removeFromLists((t) => t.groupId === groupId),
    onSuccess: (_deleted, groupId) =>
      toast.show({
        message: 'Transfer deleted',
        actionLabel: 'Undo',
        onAction: () => restore.mutate(groupId),
      }),
    onError: (error) => toast.show({ message: errorMessage(error) }),
    onSettled: invalidate,
  })

  return { remove: remove.mutateAsync, isPending: remove.isPending }
}
