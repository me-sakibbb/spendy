import type { Tables } from '@spendy/supabase'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query-keys'
import { useSupabase } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useToast } from '../toast/toast'

export type Profile = Tables<'profiles'>

export type ProfileChanges = Partial<
  Pick<
    Profile,
    | 'display_name'
    | 'theme'
    | 'display_currency'
    | 'cloud_ai_enabled'
    | 'sms_parse_mode'
    | 'low_cash_threshold_base'
  >
>

/** The signed-in user's profile row (created by the sign-up trigger). */
export function useProfile() {
  const supabase = useSupabase()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.profile(userId),
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId ?? '')
        .single()
      if (error) throw error
      return data
    },
  })
}

/**
 * Updates profile preferences (display name, theme, display currency, cloud AI) with optimistic
 * cache updates so ThemeProvider and currency display respond immediately (F30).
 */
export function useUpdateProfile() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const toast = useToast()

  return useMutation({
    mutationFn: async (changes: ProfileChanges) => {
      if (!userId) throw new Error('Not signed in')
      const { data, error } = await supabase
        .from('profiles')
        .update({ ...changes, updated_at: new Date().toISOString() })
        .eq('id', userId)
        .select('*')
        .single()
      if (error) throw error
      return data
    },
    onMutate: async (changes) => {
      const key = queryKeys.profile(userId)
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<Profile>(key)
      if (previous) {
        queryClient.setQueryData<Profile>(key, {
          ...previous,
          ...changes,
          updated_at: new Date().toISOString(),
        })
      }
      return { previous }
    },
    onSuccess: (data, changes) => {
      queryClient.setQueryData(queryKeys.profile(userId), data)
      if ('cloud_ai_enabled' in changes) {
        void queryClient.invalidateQueries({ queryKey: ['report-insight', userId] })
        void queryClient.invalidateQueries({ queryKey: queryKeys.aiCategoryAll(userId) })
      }
    },
    onError: (err, _changes, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.profile(userId), context.previous)
      }
      toast.show({ message: errorMessage(err) })
    },
  })
}

/** True when the signed-in user's JWT carries `app_role = 'admin'` (F3, F32). */
export function useIsAdmin() {
  const supabase = useSupabase()
  const token = useSession().session?.access_token

  const query = useQuery({
    queryKey: queryKeys.isAdmin(token),
    enabled: Boolean(token),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.auth.getClaims()
      if (error) return false
      return data?.claims?.app_role === 'admin'
    },
  })

  return Boolean(query.data)
}
