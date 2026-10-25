import { preferencesSchema } from '@spendy/core'
import { z } from 'zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query-keys'
import { useServices } from '../../provider/services'

const STORAGE_KEY = 'spendy.preferences-draft'

/** `complete` is set once every preference step is answered. */
const draftSchema = z.object({ preferences: preferencesSchema, complete: z.boolean() })
export type PreferencesDraft = z.output<typeof draftSchema>

/**
 * Preferences picked on "Get started" before the user has an account. Kept on the device so
 * they survive a reload, then saved to the profile when onboarding completes.
 */
export function usePreferencesDraft() {
  const { storage } = useServices()

  return useQuery({
    queryKey: queryKeys.preferencesDraft,
    staleTime: Infinity,
    queryFn: async (): Promise<PreferencesDraft | null> => {
      const raw = await storage.getItem(STORAGE_KEY).catch(() => null)
      if (!raw) return null
      try {
        const parsed = draftSchema.safeParse(JSON.parse(raw))
        return parsed.success ? parsed.data : null
      } catch {
        return null
      }
    },
  })
}

export function useSavePreferencesDraft() {
  const { storage } = useServices()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (draft: PreferencesDraft) => {
      await storage.setItem(STORAGE_KEY, JSON.stringify(draft))
      return draft
    },
    onSuccess: (draft) => queryClient.setQueryData(queryKeys.preferencesDraft, draft),
  })
}

export function useClearPreferencesDraft() {
  const { storage } = useServices()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => storage.removeItem(STORAGE_KEY),
    onSuccess: () => queryClient.setQueryData(queryKeys.preferencesDraft, null),
  })
}
