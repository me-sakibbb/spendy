import { ACCOUNT_GROUP_META, type AccountType } from '@spendy/core'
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

export const GENERIC_TEMPLATE_NAMES = new Set(['bank account', 'virtual card'])

export type TopLevelTemplateEntry =
  | { kind: 'single'; template: AssetTemplate }
  | {
      kind: 'group'
      type: AccountType
      title: string
      subtitle: string
      icon: string
      color: string
    }

/**
 * Groups active catalog templates by account type so Onboarding, Add Account, and Edit Account
 * all present the same parent categories (Bank accounts, Mobile wallets, Virtual cards, etc.)
 * and provider presets underneath.
 */
export function groupAssetTemplates(templates: readonly AssetTemplate[]) {
  const templatesByType = new Map<AccountType, AssetTemplate[]>()
  for (const t of templates) {
    const type = t.type as AccountType
    const list = templatesByType.get(type) ?? []
    list.push(t)
    templatesByType.set(type, list)
  }

  const seenTypes = new Set<AccountType>()
  const topLevelEntries: TopLevelTemplateEntry[] = []
  for (const t of templates) {
    const type = t.type as AccountType
    if (seenTypes.has(type)) continue
    seenTypes.add(type)
    const group = templatesByType.get(type) ?? [t]
    if (group.length > 1) {
      const meta = ACCOUNT_GROUP_META[type]
      topLevelEntries.push({
        kind: 'group',
        type,
        title: meta.label,
        subtitle: meta.hint,
        icon: meta.icon,
        color: meta.color,
      })
    } else {
      topLevelEntries.push({ kind: 'single', template: group[0]! })
    }
  }

  const namedTemplatesForType = (type: AccountType) =>
    (templatesByType.get(type) ?? []).filter(
      (t) => !GENERIC_TEMPLATE_NAMES.has(t.name.toLowerCase()),
    )

  const genericTemplateForType = (type: AccountType) =>
    (templatesByType.get(type) ?? []).find((t) =>
      GENERIC_TEMPLATE_NAMES.has(t.name.toLowerCase()),
    )

  return {
    templatesByType,
    topLevelEntries,
    namedTemplatesForType,
    genericTemplateForType,
  }
}
