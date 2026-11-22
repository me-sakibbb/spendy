import { useMutation, useQueryClient } from '@tanstack/react-query'

import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useHaptics, useLedger } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useToast } from '../toast/toast'

/** Wipes all financial data for the signed-in user and re-seeds default categories (F30). */
export function useResetUserData() {
  const ledger = useLedger()
  const queryClient = useQueryClient()
  const router = useAppRouter()
  const haptics = useHaptics()
  const toast = useToast()

  const mutation = useMutation({
    mutationFn: () => ledger.resetUserData(),
    onSuccess: async () => {
      await queryClient.invalidateQueries()
      haptics.success()
      toast.show({ message: 'All data reset. Fresh start!' })
      router.replace(ROUTES.home)
    },
    onError: (err) => {
      toast.show({ message: errorMessage(err) })
    },
  })

  return {
    reset: () => mutation.mutateAsync(),
    isPending: mutation.isPending,
  }
}

