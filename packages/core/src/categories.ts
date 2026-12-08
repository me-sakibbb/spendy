import { z } from 'zod'

/**
 * Lucide icon names users can pick for a category (F14). Includes every default category icon
 * (default_categories in supabase/migrations), so a seeded category always shows as picked.
 */
export const CATEGORY_ICONS = [
  'utensils',
  'shopping-basket',
  'utensils-crossed',
  'sandwich',
  'bike',
  'car',
  'car-taxi-front',
  'car-front',
  'fuel',
  'bus',
  'plane',
  'receipt',
  'receipt-text',
  'zap',
  'flame',
  'droplet',
  'wifi',
  'smartphone',
  'house',
  'key-round',
  'wrench',
  'sofa',
  'heart-pulse',
  'graduation-cap',
  'shopping-bag',
  'shirt',
  'laptop',
  'clapperboard',
  'sparkles',
  'repeat',
  'gift',
  'hand-heart',
  'briefcase',
  'store',
  'trending-up',
  'rotate-ccw',
  'wallet',
  'banknote',
  'credit-card',
  'coins',
  'piggy-bank',
  'landmark',
  'paw-print',
  'circle-ellipsis',
] as const

/** Category colors users can pick (uppercase hex); includes every default category color. */
export const CATEGORY_COLORS = [
  '#F97316',
  '#EAB308',
  '#F0B90B',
  '#22C55E',
  '#3DDC97',
  '#10B981',
  '#14B8A6',
  '#06B6D4',
  '#0EA5E9',
  '#3B82F6',
  '#6366F1',
  '#8B5CF6',
  '#A855F7',
  '#EC4899',
  '#F43F5E',
  '#EF4444',
  '#64748B',
  '#94A3B8',
] as const

/** Add and edit category (F14). Kind and parent are chosen on create and fixed after. */
export const categoryFormSchema = z.object({
  name: z.string().trim().min(1, 'Name this category').max(60, 'Use at most 60 characters'),
  icon: z.string().min(1, 'Pick an icon'),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Pick a color'),
  /** Null for a top-level category. guid, not uuid: seeded defaults use md5-derived Postgres uuids. */
  parentId: z.guid().nullable(),
})

export type CategoryFormInput = z.input<typeof categoryFormSchema>
export type CategoryFormValues = z.output<typeof categoryFormSchema>

export type CategoryAccountCandidate = {
  id: string
  parentId: string | null
  defaultAccountId: string | null
}

export type CategoryRecentAccountEntry = {
  accountId: string
  usedAt: string
}

export type ResolvedCategoryAccount = {
  accountId: string
  source: 'mapping' | 'parent_mapping' | 'history' | 'similar_history'
}

/**
 * Resolves the default liquid account for a category:
 * 1. Explicit mapping on the category itself
 * 2. Explicit mapping on its parent category
 * 3. Most recently used eligible account for this exact category
 * 4. Most recently used eligible account among similar categories (parent + siblings, or children)
 */
export function resolveCategoryAccount({
  categoryId,
  categories,
  eligibleAccountIds,
  recentByCategory,
}: {
  categoryId: string | null | undefined
  categories: ReadonlyMap<string, CategoryAccountCandidate>
  eligibleAccountIds: ReadonlySet<string>
  recentByCategory: ReadonlyMap<string, CategoryRecentAccountEntry>
}): ResolvedCategoryAccount | null {
  const cat = categoryId ? categories.get(categoryId) : undefined
  if (!cat) return null

  if (cat.defaultAccountId && eligibleAccountIds.has(cat.defaultAccountId)) {
    return { accountId: cat.defaultAccountId, source: 'mapping' }
  }

  if (cat.parentId) {
    const parent = categories.get(cat.parentId)
    if (parent?.defaultAccountId && eligibleAccountIds.has(parent.defaultAccountId)) {
      return { accountId: parent.defaultAccountId, source: 'parent_mapping' }
    }
  }

  const exact = recentByCategory.get(cat.id)
  if (exact && eligibleAccountIds.has(exact.accountId)) {
    return { accountId: exact.accountId, source: 'history' }
  }

  let best: CategoryRecentAccountEntry | null = null
  for (const candidate of categories.values()) {
    const isSimilar = cat.parentId
      ? candidate.id !== cat.id &&
        (candidate.id === cat.parentId || candidate.parentId === cat.parentId)
      : candidate.parentId === cat.id
    if (!isSimilar) continue

    const recent = recentByCategory.get(candidate.id)
    if (!recent || !eligibleAccountIds.has(recent.accountId)) continue

    if (!best || recent.usedAt.localeCompare(best.usedAt) > 0) {
      best = recent
    }
  }

  return best ? { accountId: best.accountId, source: 'similar_history' } : null
}

/** True for "Other", "Others", "Other accounts", or system fallback keys (`other`, `income_other`). */
export function isOtherLabel(label: string | null | undefined, systemKey?: string | null): boolean {
  if (systemKey === 'other' || systemKey === 'income_other') return true
  const norm = label?.trim().toLowerCase()
  return norm === 'other' || norm === 'others' || norm === 'other accounts'
}

/** Comparator that always places "Other" / "Others" / "Other accounts" at the end (returns 0 otherwise). */
export function compareOtherLast(
  a: { name?: string | null; systemKey?: string | null },
  b: { name?: string | null; systemKey?: string | null },
): number {
  return (isOtherLabel(a.name, a.systemKey) ? 1 : 0) - (isOtherLabel(b.name, b.systemKey) ? 1 : 0)
}
