import { z } from 'zod'

import { ACCOUNT_TYPES } from './accounts'
import { FEE_PRESET_KINDS, feePresetRuleSchema, type FeePresetRule } from './fees'
import { formatMoney, parseAmount, toTypedAmount } from './money'
import { ENTRY_KINDS } from './transactions'

/**
 * Schemas and helpers for the web-only Admin Panel (F31 Catalog, F32 Users & Roles).
 * Pure TypeScript so both client forms and Next.js server routes share one contract.
 */

const assetCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Z0-9:._-]{1,24}$/, 'Pick an asset')
const colorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Pick a color')
const iconSchema = z.string().min(1, 'Pick an icon')
const PERCENT_PATTERN = /^\d{1,3}(\.\d{1,6})?$/

// ---------------------------------------------------------------------------
// F31: Asset source templates
// ---------------------------------------------------------------------------

export const assetTemplateFormSchema = z.object({
  name: z.string().trim().min(1, 'Name this template').max(60, 'Use at most 60 characters'),
  type: z.enum(ACCOUNT_TYPES),
  defaultAsset: assetCodeSchema,
  icon: iconSchema,
  color: colorSchema,
  active: z.boolean(),
})

export type AssetTemplateFormInput = z.input<typeof assetTemplateFormSchema>
export type AssetTemplateFormValues = z.output<typeof assetTemplateFormSchema>

// ---------------------------------------------------------------------------
// F31: Fee presets
// ---------------------------------------------------------------------------

export const feePresetTierFormSchema = z.object({
  /** Optional inclusive upper bound in major units; empty = unlimited. */
  upTo: z.string().trim(),
  mode: z.enum(['amount', 'percent']),
  /** Major units when mode='amount', decimal percent string when mode='percent'. */
  value: z.string().trim(),
})

export type FeePresetTierForm = z.output<typeof feePresetTierFormSchema>

export const feePresetFormSchema = z.object({
  templateId: z.guid().nullable(),
  name: z.string().trim().min(1, 'Name this fee preset').max(60, 'Use at most 60 characters'),
  asset: assetCodeSchema,
  kind: z.enum(FEE_PRESET_KINDS),
  active: z.boolean(),
  fixedAmount: z.string().trim(),
  percent: z.string().trim(),
  minAmount: z.string().trim(),
  maxAmount: z.string().trim(),
  tiers: z.array(feePresetTierFormSchema),
})

export type FeePresetFormInput = z.input<typeof feePresetFormSchema>
export type FeePresetFormValues = z.output<typeof feePresetFormSchema>

export type FeeRuleBuildResult = { ok: true; rule: FeePresetRule } | { ok: false; error: string }

function parseMinorField(raw: string, scale: number, label: string): bigint | string {
  const parsed = parseAmount(raw, scale)
  if (parsed === null) return `Enter a valid ${label}`
  return parsed
}

/**
 * Converts admin form major-unit inputs into a validated `FeePresetRule` whose JSON matches
 * Postgres's `valid_fee_params(kind, params)` constraint.
 */
export function toFeePresetRule(
  values: Pick<
    FeePresetFormValues,
    'kind' | 'fixedAmount' | 'percent' | 'minAmount' | 'maxAmount' | 'tiers'
  >,
  scale: number,
): FeeRuleBuildResult {
  if (values.kind === 'fixed') {
    const amount = parseMinorField(values.fixedAmount, scale, 'fixed amount')
    if (typeof amount === 'string') return { ok: false, error: amount }
    const candidate = { kind: 'fixed' as const, params: { amount: amount.toString() } }
    const check = feePresetRuleSchema.safeParse(candidate)
    return check.success
      ? { ok: true, rule: check.data }
      : { ok: false, error: 'Invalid fixed fee' }
  }

  if (values.kind === 'percent') {
    if (!PERCENT_PATTERN.test(values.percent)) {
      return { ok: false, error: 'Enter a percentage like 1.85' }
    }
    let min: bigint | undefined
    let max: bigint | undefined
    if (values.minAmount) {
      const parsed = parseMinorField(values.minAmount, scale, 'minimum fee')
      if (typeof parsed === 'string') return { ok: false, error: parsed }
      min = parsed
    }
    if (values.maxAmount) {
      const parsed = parseMinorField(values.maxAmount, scale, 'maximum fee')
      if (typeof parsed === 'string') return { ok: false, error: parsed }
      max = parsed
    }
    if (min !== undefined && max !== undefined && min > max) {
      return { ok: false, error: 'Minimum fee cannot exceed maximum fee' }
    }
    const params: { percent: string; min?: string; max?: string } = { percent: values.percent }
    if (min !== undefined) params.min = min.toString()
    if (max !== undefined) params.max = max.toString()
    const check = feePresetRuleSchema.safeParse({ kind: 'percent', params })
    return check.success
      ? { ok: true, rule: check.data }
      : { ok: false, error: 'Invalid percent fee' }
  }

  // tiered
  if (values.tiers.length === 0) {
    return { ok: false, error: 'Add at least one tier' }
  }
  const parsedTiers: ({ up_to?: string; amount: string } | { up_to?: string; percent: string })[] =
    []
  for (let i = 0; i < values.tiers.length; i++) {
    const tier = values.tiers[i]
    if (!tier) continue
    let upTo: string | undefined
    if (tier.upTo) {
      const parsed = parseMinorField(tier.upTo, scale, `tier ${i + 1} upper bound`)
      if (typeof parsed === 'string') return { ok: false, error: parsed }
      upTo = parsed.toString()
    }
    if (tier.mode === 'amount') {
      const parsed = parseMinorField(tier.value, scale, `tier ${i + 1} fee amount`)
      if (typeof parsed === 'string') return { ok: false, error: parsed }
      parsedTiers.push(
        upTo !== undefined
          ? { up_to: upTo, amount: parsed.toString() }
          : { amount: parsed.toString() },
      )
    } else {
      if (!PERCENT_PATTERN.test(tier.value)) {
        return { ok: false, error: `Enter a valid percentage for tier ${i + 1}` }
      }
      parsedTiers.push(
        upTo !== undefined ? { up_to: upTo, percent: tier.value } : { percent: tier.value },
      )
    }
  }
  const check = feePresetRuleSchema.safeParse({ kind: 'tiered', params: parsedTiers })
  return check.success ? { ok: true, rule: check.data } : { ok: false, error: 'Invalid tiered fee' }
}

/** Converts a stored `FeePresetRule` back to major-unit form defaults. */
export function fromFeePresetRule(
  rule: FeePresetRule,
  scale: number,
): Pick<
  FeePresetFormValues,
  'kind' | 'fixedAmount' | 'percent' | 'minAmount' | 'maxAmount' | 'tiers'
> {
  if (rule.kind === 'fixed') {
    return {
      kind: 'fixed',
      fixedAmount: toTypedAmount(BigInt(rule.params.amount), scale),
      percent: '',
      minAmount: '',
      maxAmount: '',
      tiers: [{ upTo: '', mode: 'amount', value: '' }],
    }
  }
  if (rule.kind === 'percent') {
    return {
      kind: 'percent',
      fixedAmount: '',
      percent: rule.params.percent,
      minAmount: rule.params.min ? toTypedAmount(BigInt(rule.params.min), scale) : '',
      maxAmount: rule.params.max ? toTypedAmount(BigInt(rule.params.max), scale) : '',
      tiers: [{ upTo: '', mode: 'amount', value: '' }],
    }
  }
  return {
    kind: 'tiered',
    fixedAmount: '',
    percent: '',
    minAmount: '',
    maxAmount: '',
    tiers: rule.params.map((t) => ({
      upTo: t.up_to ? toTypedAmount(BigInt(t.up_to), scale) : '',
      mode: 'amount' in t ? 'amount' : 'percent',
      value: 'amount' in t ? toTypedAmount(BigInt(t.amount), scale) : t.percent,
    })),
  }
}

/** Human-readable one-line summary of a fee preset rule for admin tables. */
export function describeFeePreset(rule: FeePresetRule, asset: string, scale: number): string {
  if (rule.kind === 'fixed') {
    return `${formatMoney(BigInt(rule.params.amount), asset, scale)} flat`
  }
  if (rule.kind === 'percent') {
    const bounds: string[] = []
    if (rule.params.min) bounds.push(`min ${formatMoney(BigInt(rule.params.min), asset, scale)}`)
    if (rule.params.max) bounds.push(`max ${formatMoney(BigInt(rule.params.max), asset, scale)}`)
    return bounds.length > 0
      ? `${rule.params.percent}% (${bounds.join(', ')})`
      : `${rule.params.percent}%`
  }
  const count = rule.params.length
  return `${count} tier${count === 1 ? '' : 's'}`
}

// ---------------------------------------------------------------------------
// F31: Default categories
// ---------------------------------------------------------------------------

export const defaultCategoryFormSchema = z.object({
  kind: z.enum(ENTRY_KINDS),
  parentId: z.guid().nullable(),
  name: z.string().trim().min(1, 'Name this category').max(60, 'Use at most 60 characters'),
  icon: iconSchema,
  color: colorSchema,
})

export type DefaultCategoryFormInput = z.input<typeof defaultCategoryFormSchema>
export type DefaultCategoryFormValues = z.output<typeof defaultCategoryFormSchema>

// ---------------------------------------------------------------------------
// F32: User and role management actions
// ---------------------------------------------------------------------------

export const ADMIN_USER_ACTIONS = ['suspend', 'reactivate', 'promote', 'demote'] as const
export type AdminUserAction = (typeof ADMIN_USER_ACTIONS)[number]

export const adminUserActionSchema = z.object({
  action: z.enum(ADMIN_USER_ACTIONS),
})

export const ADMIN_SUPPORT_ACTIONS = ['resend_verification', 'send_password_reset'] as const
export type AdminSupportAction = (typeof ADMIN_SUPPORT_ACTIONS)[number]

export const adminSupportActionSchema = z.object({
  action: z.enum(ADMIN_SUPPORT_ACTIONS),
})

// ---------------------------------------------------------------------------
// F31 / F33: Assets & crypto coins catalog
// ---------------------------------------------------------------------------

export const adminAssetFormSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9:._-]{1,24}$/, 'Use 1–24 uppercase letters, digits or :._-'),
    name: z
      .string()
      .trim()
      .min(1, 'Enter a coin or currency name')
      .max(60, 'Use at most 60 characters'),
    kind: z.enum(['fiat', 'crypto', 'stock']),
    scale: z.number().int().min(0, 'Scale must be 0–8').max(8, 'Scale must be 0–8'),
    binanceSymbol: z
      .string()
      .trim()
      .toUpperCase()
      .refine(
        (v) => v === '' || /^[A-Z0-9]{3,20}$/.test(v),
        'Use a Binance pair like BTCUSDT or leave empty',
      ),
  })
  .refine((v) => v.kind !== 'crypto' || v.code === 'USDT' || v.binanceSymbol !== '', {
    path: ['binanceSymbol'],
    message: 'Enter a Binance USDT symbol (e.g. ETHUSDT) for live pricing',
  })

export type AdminAssetFormInput = z.input<typeof adminAssetFormSchema>
export type AdminAssetFormValues = z.output<typeof adminAssetFormSchema>

// ---------------------------------------------------------------------------
// F32: Email allowlist (invite-only access control)
// ---------------------------------------------------------------------------

const normalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(320, 'Email is too long')
  .pipe(z.email('Enter a valid email address'))

/**
 * Splits a free-text list of emails (newline, comma, semicolon, or whitespace separated),
 * normalizes to lowercase, deduplicates, and separates valid from invalid entries.
 */
export function parseAllowedEmailsInput(raw: string): { valid: string[]; invalid: string[] } {
  const tokens = raw
    .split(/[\s,;]+/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)

  const seen = new Set<string>()
  const valid: string[] = []
  const invalid: string[] = []

  for (const token of tokens) {
    if (seen.has(token)) continue
    seen.add(token)
    const parsed = normalizedEmailSchema.safeParse(token)
    if (parsed.success) {
      valid.push(parsed.data)
    } else {
      invalid.push(token)
    }
  }
  return { valid, invalid }
}

export const adminAddAllowedEmailsSchema = z.object({
  emails: z
    .array(normalizedEmailSchema)
    .min(1, 'Enter at least one valid email address')
    .max(200, 'Add at most 200 emails at a time'),
  note: z
    .string()
    .trim()
    .max(200, 'Use at most 200 characters')
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
})

export const adminToggleAllowlistSchema = z.object({
  enabled: z.boolean(),
})

export const adminDeleteAllowedEmailSchema = z.object({
  email: normalizedEmailSchema,
})
