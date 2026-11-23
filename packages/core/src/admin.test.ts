import { describe, expect, it } from 'vitest'

import {
  adminAddAllowedEmailsSchema,
  adminDeleteAllowedEmailSchema,
  adminSupportActionSchema,
  adminToggleAllowlistSchema,
  adminUserActionSchema,
  describeFeePreset,
  fromFeePresetRule,
  parseAllowedEmailsInput,
  toFeePresetRule,
} from './admin'
import { transferFee } from './fees'

describe('fee preset admin rule conversions', () => {
  const emptyBase = {
    fixedAmount: '',
    percent: '',
    minAmount: '',
    maxAmount: '',
    tiers: [],
  }

  it('round-trips a fixed fee preset in BDT', () => {
    const built = toFeePresetRule({ ...emptyBase, kind: 'fixed', fixedAmount: '15.5' }, 2)
    expect(built).toEqual({ ok: true, rule: { kind: 'fixed', params: { amount: '1550' } } })
    if (!built.ok) return
    expect(describeFeePreset(built.rule, 'BDT', 2)).toBe('৳15.50 flat')
    expect(fromFeePresetRule(built.rule, 2).fixedAmount).toBe('15.5')
  })

  it('round-trips a percent fee with min and max bounds', () => {
    const built = toFeePresetRule(
      { ...emptyBase, kind: 'percent', percent: '1.395', minAmount: '5', maxAmount: '50' },
      2,
    )
    expect(built).toEqual({
      ok: true,
      rule: { kind: 'percent', params: { percent: '1.395', min: '500', max: '5000' } },
    })
    if (!built.ok) return
    expect(describeFeePreset(built.rule, 'BDT', 2)).toBe('1.395% (min ৳5.00, max ৳50.00)')
    const back = fromFeePresetRule(built.rule, 2)
    expect(back.percent).toBe('1.395')
    expect(back.minAmount).toBe('5')
    expect(back.maxAmount).toBe('50')
  })

  it('rejects percent fee when min exceeds max', () => {
    const built = toFeePresetRule(
      { ...emptyBase, kind: 'percent', percent: '1.5', minAmount: '50', maxAmount: '10' },
      2,
    )
    expect(built.ok).toBe(false)
  })

  it('builds and computes tiered fees', () => {
    const built = toFeePresetRule(
      {
        ...emptyBase,
        kind: 'tiered',
        tiers: [
          { upTo: '1000', mode: 'amount', value: '5' },
          { upTo: '', mode: 'percent', value: '1.5' },
        ],
      },
      2,
    )
    expect(built).toEqual({
      ok: true,
      rule: {
        kind: 'tiered',
        params: [{ up_to: '100000', amount: '500' }, { percent: '1.5' }],
      },
    })
    if (!built.ok) return
    expect(describeFeePreset(built.rule, 'BDT', 2)).toBe('2 tiers')
    expect(transferFee(50_000n, built.rule)).toBe(500n)
    expect(transferFee(200_000n, built.rule)).toBe(3000n)
  })

  it('rejects empty tiered list', () => {
    expect(toFeePresetRule({ ...emptyBase, kind: 'tiered', tiers: [] }, 2).ok).toBe(false)
  })
})

describe('admin user & support action schemas', () => {
  it('accepts valid actions and rejects unknown ones', () => {
    expect(adminUserActionSchema.safeParse({ action: 'suspend' }).success).toBe(true)
    expect(adminUserActionSchema.safeParse({ action: 'demote' }).success).toBe(true)
    expect(adminUserActionSchema.safeParse({ action: 'delete' }).success).toBe(false)

    expect(adminSupportActionSchema.safeParse({ action: 'resend_verification' }).success).toBe(true)
    expect(adminSupportActionSchema.safeParse({ action: 'send_password_reset' }).success).toBe(true)
    expect(adminSupportActionSchema.safeParse({ action: 'login_as' }).success).toBe(false)
  })
})

describe('email allowlist helpers and schemas', () => {
  it('parses, normalizes, deduplicates, and separates invalid emails', () => {
    const result = parseAllowedEmailsInput(
      'Alice@Example.com, bob@example.com;\nALICE@example.com  not-an-email\ncarol@test.io',
    )
    expect(result).toEqual({
      valid: ['alice@example.com', 'bob@example.com', 'carol@test.io'],
      invalid: ['not-an-email'],
    })
  })

  it('validates add, toggle, and delete allowlist payloads', () => {
    const added = adminAddAllowedEmailsSchema.safeParse({
      emails: ['  User@Example.COM '],
      note: '  Beta tester  ',
    })
    expect(added.success).toBe(true)
    if (added.success) {
      expect(added.data).toEqual({ emails: ['user@example.com'], note: 'Beta tester' })
    }

    expect(adminAddAllowedEmailsSchema.safeParse({ emails: [] }).success).toBe(false)
    expect(adminToggleAllowlistSchema.safeParse({ enabled: true }).success).toBe(true)
    expect(adminToggleAllowlistSchema.safeParse({ enabled: 'yes' }).success).toBe(false)

    const del = adminDeleteAllowedEmailSchema.safeParse({ email: 'USER@Example.com' })
    expect(del.success).toBe(true)
    if (del.success) expect(del.data.email).toBe('user@example.com')
  })
})
