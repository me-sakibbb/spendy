import { z } from 'zod'

import { convertMinor } from './money'

/**
 * Transfer fee presets (F17), mirroring `fee_presets` (system-design 4.2). Money values are
 * minor units of the preset's asset as strings; percentages are exact decimal strings
 * ("1.85" = 1.85% of the amount).
 */

const minorSchema = z.string().regex(/^\d{1,18}$/)
const percentSchema = z.string().regex(/^\d{1,3}(\.\d{1,6})?$/)

export const FEE_PRESET_KINDS = ['fixed', 'percent', 'tiered'] as const
export type FeePresetKind = (typeof FEE_PRESET_KINDS)[number]

const fixedParamsSchema = z.object({ amount: minorSchema })
const percentParamsSchema = z.object({
  percent: percentSchema,
  min: minorSchema.optional(),
  max: minorSchema.optional(),
})
/** `up_to` is inclusive; a tier without it has no upper bound. Each tier has amount or percent. */
const tierSchema = z.union([
  z.object({ up_to: minorSchema.optional(), amount: minorSchema }),
  z.object({ up_to: minorSchema.optional(), percent: percentSchema }),
])
const tieredParamsSchema = z.array(tierSchema).min(1)

export const feePresetRuleSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('fixed'), params: fixedParamsSchema }),
  z.object({ kind: z.literal('percent'), params: percentParamsSchema }),
  z.object({ kind: z.literal('tiered'), params: tieredParamsSchema }),
])
export type FeePresetRule = z.infer<typeof feePresetRuleSchema>

export type FeePreset = FeePresetRule & {
  id: string
  templateId: string | null
  name: string
  asset: string
}

/** `percent`% of `amount`, rounded half-up to the minor unit (amounts are never negative). */
function percentOf(amount: bigint, percent: string): bigint {
  // amount × percent / 100 == convertMinor treating the amount as having 2 extra decimals.
  return convertMinor(amount, 2, percent, 0)
}

function clamp(value: bigint, min?: string, max?: string): bigint {
  if (min !== undefined && value < BigInt(min)) return BigInt(min)
  if (max !== undefined && value > BigInt(max)) return BigInt(max)
  return value
}

/**
 * The fee for moving `amount` (unsigned minor units) under a preset (system-design 5).
 * Tiers are checked in order; the first whose `up_to` covers the amount applies, else the last.
 */
export function transferFee(amount: bigint, rule: FeePresetRule): bigint {
  if (amount <= 0n) return 0n
  switch (rule.kind) {
    case 'fixed':
      return BigInt(rule.params.amount)
    case 'percent':
      return clamp(percentOf(amount, rule.params.percent), rule.params.min, rule.params.max)
    case 'tiered': {
      const tiers = rule.params
      const tier =
        tiers.find((t) => t.up_to === undefined || amount <= BigInt(t.up_to)) ??
        tiers[tiers.length - 1]
      if (!tier) return 0n
      return 'amount' in tier ? BigInt(tier.amount) : percentOf(amount, tier.percent)
    }
  }
}
