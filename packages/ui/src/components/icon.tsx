import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Banknote,
  Bitcoin,
  Briefcase,
  ChartPie,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cloud,
  CloudOff,
  Coins,
  CreditCard,
  Gift,
  House,
  Landmark,
  Pencil,
  PiggyBank,
  Plus,
  ReceiptText,
  Scale,
  Settings,
  ShoppingBag,
  Smartphone,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react-native'
import { cssInterop } from 'nativewind'

import { isIconName, type IconName, type IconProps } from './icon-names'

const ICONS: Record<IconName, LucideIcon> = {
  wallet: Wallet,
  smartphone: Smartphone,
  landmark: Landmark,
  bitcoin: Bitcoin,
  banknote: Banknote,
  'credit-card': CreditCard,
  'piggy-bank': PiggyBank,
  coins: Coins,
  briefcase: Briefcase,
  house: House,
  gift: Gift,
  'shopping-bag': ShoppingBag,
  'arrow-left': ArrowLeft,
  'chevron-right': ChevronRight,
  'chevron-up': ChevronUp,
  'chevron-down': ChevronDown,
  plus: Plus,
  check: Check,
  pencil: Pencil,
  scale: Scale,
  archive: Archive,
  'archive-restore': ArchiveRestore,
  'receipt-text': ReceiptText,
  'chart-pie': ChartPie,
  'chevron-left': ChevronLeft,
  settings: Settings,
  cloud: Cloud,
  'cloud-off': CloudOff,
  x: X,
}

// Lets text color classes (e.g. `text-primary`) set the SVG stroke on Android.
for (const Component of Object.values(ICONS)) {
  cssInterop(Component, {
    className: { target: 'style', nativeStyleToProp: { color: true } },
  })
}

/** A lucide icon by name; unknown names (e.g. a newer catalog icon) fall back to a wallet. */
function Icon({ name, size = 20, color, className }: IconProps) {
  const Component = ICONS[isIconName(name) ? name : 'wallet']
  return <Component size={size} color={color} className={className} />
}

export { Icon }
export type { IconName, IconProps }
