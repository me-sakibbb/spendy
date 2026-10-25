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
} from 'lucide-react'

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

/** Web side of Icon: DOM SVGs (stroke = currentColor), so the web bundle skips react-native-svg. */
function Icon({ name, size = 20, color, className }: IconProps) {
  const Component = ICONS[isIconName(name) ? name : 'wallet']
  return (
    <Component
      size={size}
      color={color}
      className={className}
      aria-hidden="true"
      focusable="false"
    />
  )
}

export { Icon }
export type { IconName, IconProps }
