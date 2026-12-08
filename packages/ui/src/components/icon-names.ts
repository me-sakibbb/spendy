/**
 * Lucide icons the app renders, by their lucide.dev name. Account icons are stored by these
 * names in the database (accounts.icon, asset_templates.icon), so never rename one.
 */
export const ICON_NAMES = [
  // Accounts (ACCOUNT_ICONS in @spendy/core)
  'wallet',
  'smartphone',
  'landmark',
  'bitcoin',
  'banknote',
  'credit-card',
  'piggy-bank',
  'coins',
  'briefcase',
  'house',
  'gift',
  'shopping-bag',
  'train-front',
  // Categories (default_categories in supabase/migrations)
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
  'receipt',
  'zap',
  'flame',
  'droplet',
  'wifi',
  'key-round',
  'wrench',
  'heart-pulse',
  'graduation-cap',
  'shirt',
  'laptop',
  'sofa',
  'clapperboard',
  'sparkles',
  'repeat',
  'hand-heart',
  'plane',
  'circle-ellipsis',
  'store',
  'trending-up',
  'rotate-ccw',
  'paw-print',
  // Interface
  'arrow-left',
  'arrow-left-right',
  'arrow-up-down',
  'arrow-down-left',
  'arrow-up-right',
  'refresh-cw',
  'trending-down',
  'chevron-right',
  'chevron-up',
  'chevron-down',
  'plus',
  'check',
  'pencil',
  'scale',
  'archive',
  'archive-restore',
  'receipt-text',
  'chart-pie',
  'chevron-left',
  'settings',
  'cloud',
  'cloud-off',
  'x',
  'search',
  'delete',
  'sliders-horizontal',
  'calendar',
  'tag',
  'trash',
  'eye',
  'eye-off',
  'calendar-clock',
  'hand-coins',
  'target',
  'lightbulb',
  'users',
  'user-plus',
  'phone',
  'clock',
  'check-circle-2',
  'alert-circle',
  'download',
  'sun',
  'moon',
  'shield',
  'pause',
  'play',
  'skip-forward',
  'bell',
  'message-square',
] as const

export type IconName = (typeof ICON_NAMES)[number]

export function isIconName(name: string): name is IconName {
  return (ICON_NAMES as readonly string[]).includes(name)
}

export type IconProps = {
  name: string
  size?: number
  /** Raw color, e.g. an account's color. Without it the icon takes the text color class. */
  color?: string
  className?: string
}
