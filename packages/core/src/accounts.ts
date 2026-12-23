import { z } from 'zod'

import { accountNameSchema, amountInputSchema } from './profile'

/** Mirrors the `type` check on accounts and asset_templates (system-design 4.2). */
export const ACCOUNT_TYPES = [
  'cash',
  'mobile_wallet',
  'bank',
  'crypto_exchange',
  'stock_broker',
  'virtual_card',
  'transit_card',
  'custom',
] as const
export type AccountType = (typeof ACCOUNT_TYPES)[number]

/** Custom accounts can't be crypto exchanges or stock brokerages; those come from the catalog (F7). */
export const CUSTOM_ACCOUNT_TYPES = [
  'cash',
  'mobile_wallet',
  'bank',
  'virtual_card',
  'transit_card',
  'custom',
] as const
export const CUSTOM_ACCOUNT_ASSETS = ['BDT', 'USD'] as const

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: 'Cash',
  mobile_wallet: 'Mobile wallet',
  bank: 'Bank',
  crypto_exchange: 'Crypto exchange',
  stock_broker: 'Stocks',
  virtual_card: 'Virtual card',
  transit_card: 'Transit card',
  custom: 'Other',
}

export const ACCOUNT_GROUP_META: Record<
  AccountType,
  { label: string; icon: string; color: string; hint: string }
> = {
  cash: { label: 'Cash', icon: 'wallet', color: '#3DDC97', hint: 'BDT' },
  mobile_wallet: {
    label: 'Mobile wallets',
    icon: 'smartphone',
    color: '#E2136E',
    hint: 'bKash, Nagad, Rocket & more',
  },
  bank: {
    label: 'Bank accounts',
    icon: 'landmark',
    color: '#3B82F6',
    hint: 'City Bank, BRAC Bank, EBL & more',
  },
  crypto_exchange: {
    label: 'Crypto',
    icon: 'bitcoin',
    color: '#F0B90B',
    hint: 'Binance & crypto wallets',
  },
  stock_broker: {
    label: 'Stocks',
    icon: 'trending-up',
    color: '#14B8A6',
    hint: 'US (USD) & DSE (BDT)',
  },
  virtual_card: {
    label: 'Virtual cards',
    icon: 'credit-card',
    color: '#A855F7',
    hint: 'RedotPay, Payoneer & more',
  },
  transit_card: {
    label: 'Transit cards',
    icon: 'train-front',
    color: '#0EA5E9',
    hint: 'Rapid Pass · BDT',
  },
  custom: {
    label: 'Other accounts',
    icon: 'briefcase',
    color: '#64748B',
    hint: 'Custom accounts',
  },
}

/** True for multi-holding portfolio accounts whose balance lives under sub-assets. */
export function isPortfolioAccount(type: AccountType): boolean {
  return type === 'crypto_exchange' || type === 'stock_broker'
}

/** Default liquidity by account type when AI classification is off or unavailable. */
export function defaultAccountIsLiquid(type: AccountType): boolean {
  return type !== 'stock_broker' && type !== 'crypto_exchange'
}

/** Lucide icon names users can pick; includes every catalog template icon. */
export const ACCOUNT_ICONS = [
  'wallet',
  'smartphone',
  'landmark',
  'bitcoin',
  'trending-up',
  'train-front',
  'banknote',
  'credit-card',
  'piggy-bank',
  'coins',
  'briefcase',
  'house',
  'gift',
  'shopping-bag',
] as const
export type AccountIcon = (typeof ACCOUNT_ICONS)[number]

/** Account colors users can pick; includes every catalog template color. */
export const ACCOUNT_COLORS = [
  '#3DDC97',
  '#E2136E',
  '#F6921E',
  '#8C3494',
  '#3B82F6',
  '#F0B90B',
  '#14B8A6',
  '#0EA5E9',
  '#EF4444',
  '#64748B',
  '#A855F7',
] as const

/**
 * The name to show after picking a different template: keeps a name the user typed, but
 * replaces an empty one or the previous template's default.
 */
export function nextAccountName(current: string, previousDefault: string, nextDefault: string) {
  const name = current.trim()
  return !name || name === previousDefault ? nextDefault : current
}

const colorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Pick a color')
const iconSchema = z.string().min(1, 'Pick an icon')

/**
 * Add account (F4, F7). With a template, type and asset come from it (the server ignores the
 * form's); custom accounts (templateId null) pick them.
 */
export const accountFormSchema = z.object({
  templateId: z.uuid().nullable(),
  name: accountNameSchema,
  type: z.enum(CUSTOM_ACCOUNT_TYPES),
  asset: z.enum(CUSTOM_ACCOUNT_ASSETS),
  icon: iconSchema,
  color: colorSchema,
  openingBalance: amountInputSchema,
  isLiquid: z.boolean(),
})

export type AccountFormInput = z.input<typeof accountFormSchema>
export type AccountFormValues = z.output<typeof accountFormSchema>

/** Fields that can change after creation; type, currency and opening balance are fixed (F5). */
export const accountEditSchema = z.object({
  name: accountNameSchema,
  icon: iconSchema,
  color: colorSchema,
  includeInNetWorth: z.boolean(),
  showOnHome: z.boolean(),
  isLiquid: z.boolean(),
  lowBalanceThreshold: amountInputSchema,
})

export type AccountEditInput = z.input<typeof accountEditSchema>
export type AccountEditValues = z.output<typeof accountEditSchema>

/** Reconcile (F5): the balance the user actually has; checked against the scale on submit. */
export const reconcileSchema = z.object({
  actualBalance: amountInputSchema.min(1, 'Enter the actual balance'),
  note: z.string().trim().max(500, 'Use at most 500 characters'),
})

export type ReconcileInput = z.input<typeof reconcileSchema>
export type ReconcileValues = z.output<typeof reconcileSchema>
