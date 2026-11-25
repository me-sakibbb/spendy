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
