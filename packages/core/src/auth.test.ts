import { describe, expect, it } from 'vitest'

import {
  OTP_LENGTH,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
  verifyEmailSchema,
} from './auth'
import { onboardingSchema, preferencesSchema } from './profile'

describe('auth schemas', () => {
  it('trims emails and rejects invalid ones', () => {
    expect(signInSchema.parse({ email: ' a@b.co ', password: 'x' }).email).toBe('a@b.co')
    expect(signInSchema.safeParse({ email: 'nope', password: 'x' }).success).toBe(false)
  })

  it('requires a password of at least 8 characters on sign up', () => {
    expect(signUpSchema.safeParse({ email: 'a@b.co', password: 'longenough' }).success).toBe(true)
    const short = signUpSchema.safeParse({ email: 'a@b.co', password: 'short' })
    expect(short.error?.issues[0]?.path).toEqual(['password'])
  })

  it('accepts only numeric codes of the OTP length', () => {
    const code = '1'.repeat(OTP_LENGTH)
    expect(verifyEmailSchema.safeParse({ email: 'a@b.co', token: code }).success).toBe(true)
    expect(verifyEmailSchema.safeParse({ email: 'a@b.co', token: '12a456' }).success).toBe(false)
    expect(verifyEmailSchema.safeParse({ email: 'a@b.co', token: '123' }).success).toBe(false)
    expect(
      resetPasswordSchema.safeParse({
        email: 'a@b.co',
        token: code,
        password: 'longenough',
      }).success,
    ).toBe(true)
  })
})

describe('onboardingSchema', () => {
  const valid = {
    displayName: ' Rina ',
    theme: 'dark',
    displayCurrency: 'BDT',
    cloudAiEnabled: true,
    templateId: '0194a7f2-6c1e-7a3b-9c2d-1e2f3a4b5c6d',
    accountName: 'Pocket cash',
    openingBalance: '1,250.50',
  } as const

  it('accepts a complete onboarding form', () => {
    expect(onboardingSchema.parse(valid).displayName).toBe('Rina')
  })

  it('rejects unknown themes, currencies and malformed amounts', () => {
    expect(onboardingSchema.safeParse({ ...valid, theme: 'blue' }).success).toBe(false)
    expect(onboardingSchema.safeParse({ ...valid, displayCurrency: 'EUR' }).success).toBe(false)
    expect(onboardingSchema.safeParse({ ...valid, openingBalance: '-5' }).success).toBe(false)
  })
})

describe('preferencesSchema', () => {
  it('keeps only the pre-sign-up fields', () => {
    const parsed = preferencesSchema.parse({
      displayName: 'Rina',
      theme: 'light',
      displayCurrency: 'USD',
      cloudAiEnabled: false,
      accountName: 'ignored',
    })
    expect(parsed).toEqual({
      displayName: 'Rina',
      theme: 'light',
      displayCurrency: 'USD',
      cloudAiEnabled: false,
      smsParseMode: 'off',
    })
  })
})
