import { useQuery } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query-keys'
import { useSupabase } from '../../provider/services'

/** Active account templates (F7) with their default asset's scale, in catalog order. */
export function useAssetTemplates() {
  const supabase = useSupabase()

  return useQuery({
    queryKey: queryKeys.assetTemplates,
    staleTime: 60 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('asset_templates')
        .select('id, name, type, icon, color, default_asset, asset:assets!inner(code, scale)')
        .eq('active', true)
        .order('sort_order')
      if (error) throw error
      return data
    },
  })
}

export type AssetTemplate = NonNullable<ReturnType<typeof useAssetTemplates>['data']>[number]
