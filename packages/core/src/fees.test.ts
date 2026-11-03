import { describe, expect, it } from 'vitest'

import { feePresetRuleSchema, transferFee, type FeePresetRule } from './fees'

describe('transferFee', () => {
  it('charges a fixed amount', () => {
    expect(transferFee(100000n, { kind: 'fixed', params: { amount: '500' } })).toBe(500n)
  })

  it('charges a percentage, rounding half-up to the minor unit', () => {
    const agent = { kind: 'percent', params: { percent: '1.85' } } as const
    // ৳1,000 at 1.85% = ৳18.50
    expect(transferFee(100000n, agent)).toBe(1850n)
    // ৳10.10 at 1.85% = 18.685 poisha -> 19
    expect(transferFee(1010n, agent)).toBe(19n)
    // ৳1,000 at 1.395% = ৳13.95 (bKash Priyo)
    expect(transferFee(100000n, { kind: 'percent', params: { percent: '1.395' } })).toBe(1395n)
  })

  it('clamps a percentage to min and max', () => {
    const rule = { kind: 'percent', params: { percent: '1', min: '500', max: '2000' } } as const
    expect(transferFee(10000n, rule)).toBe(500n)
    expect(transferFee(100000n, rule)).toBe(1000n)
    expect(transferFee(1000000n, rule)).toBe(2000n)
  })

  it('picks the first tier that covers the amount (inclusive), else the last', () => {
    const rule: FeePresetRule = {
      kind: 'tiered',
      params: [
        { up_to: '50000', amount: '500' },
        { up_to: '100000', percent: '1' },
        { amount: '2500' },
      ],
    }
    expect(transferFee(50000n, rule)).toBe(500n)
    expect(transferFee(50001n, rule)).toBe(500n)
    expect(transferFee(100000n, rule)).toBe(1000n)
    expect(transferFee(100001n, rule)).toBe(2500n)
    const bounded: FeePresetRule = {
      kind: 'tiered',
      params: [
        { up_to: '1000', amount: '10' },
        { up_to: '2000', amount: '20' },
      ],
    }
    expect(transferFee(5000n, bounded)).toBe(20n)
  })

  it('charges nothing on a zero amount', () => {
    expect(transferFee(0n, { kind: 'fixed', params: { amount: '500' } })).toBe(0n)
  })
})

describe('feePresetRuleSchema', () => {
  it('accepts each kind', () => {
    expect(
      feePresetRuleSchema.safeParse({ kind: 'percent', params: { percent: '1.85' } }).success,
    ).toBe(true)
    expect(
      feePresetRuleSchema.safeParse({ kind: 'fixed', params: { amount: '500' } }).success,
    ).toBe(true)
    expect(
      feePresetRuleSchema.safeParse({ kind: 'tiered', params: [{ up_to: '100', amount: '5' }] })
        .success,
    ).toBe(true)
  })

  it('rejects malformed params', () => {
    expect(
      feePresetRuleSchema.safeParse({ kind: 'percent', params: { percent: '1,85' } }).success,
    ).toBe(false)
    expect(feePresetRuleSchema.safeParse({ kind: 'fixed', params: { amount: 5 } }).success).toBe(
      false,
    )
    expect(feePresetRuleSchema.safeParse({ kind: 'tiered', params: [] }).success).toBe(false)
  })
})
