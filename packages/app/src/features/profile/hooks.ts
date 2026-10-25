import type { Tables } from '@spendy/supabase'
import { useQuery } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query-keys'
import { useSupabase } from '../../provider/services'
import { useSession } from '../auth/session'

export type Profile = Tables<'profiles'>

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
