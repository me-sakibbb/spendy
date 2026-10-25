import { z } from 'zod'

import { FIAT_CURRENCIES, type FiatCurrency } from './constants'

export const THEMES = ['system', 'light', 'dark'] as const
export type ThemePreference = (typeof THEMES)[number]

export const DISPLAY_CURRENCIES = Object.keys(FIAT_CURRENCIES) as [FiatCurrency, ...FiatCurrency[]]

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter your name')
  .max(60, 'Use at most 60 characters')

export const accountNameSchema = z
  .string()
  .trim()
  .min(1, 'Name this account')
  .max(60, 'Use at most 60 characters')

/** Opening balances are validated against the account's asset scale when submitted. */
export const amountInputSchema = z
  .string()
  .trim()
  .regex(/^[\d,]*(\.\d*)?$/, 'Enter an amount like 1250.50')

export const onboardingSchema = z.object({
  displayName: displayNameSchema,
  theme: z.enum(THEMES),
  displayCurrency: z.enum(DISPLAY_CURRENCIES),
  cloudAiEnabled: z.boolean(),
  templateId: z.uuid('Pick an account type'),
  accountName: accountNameSchema,
  openingBalance: amountInputSchema,
})

export type OnboardingInput = z.input<typeof onboardingSchema>
export type OnboardingValues = z.output<typeof onboardingSchema>

/** Fields shown on each onboarding step, in order; used to validate one step at a time. */
export const ONBOARDING_STEPS = [
  ['displayName'],
  ['theme'],
  ['displayCurrency', 'cloudAiEnabled'],
  ['templateId', 'accountName', 'openingBalance'],
] as const satisfies readonly (readonly (keyof OnboardingInput)[])[]

/**
 * Steps 0-2 are preferences, asked before sign-up on "Get started" and kept on the device
 * as a draft. The account step needs a signed-in user, so it comes after verification.
 */
export const PREFERENCE_STEP_COUNT = 3

export const preferencesSchema = onboardingSchema.pick({
  displayName: true,
  theme: true,
  displayCurrency: true,
  cloudAiEnabled: true,
})

export type Preferences = z.output<typeof preferencesSchema>

/** Up to two initials for the avatar, e.g. "Sakib Hasan" → "SH"; "?" when there's no name. */
export function initials(displayName: string | null | undefined): string {
  const words = (displayName ?? '').trim().split(/\s+/).filter(Boolean)
  const first = words[0]?.[0] ?? ''
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : ''
  return (first + last).toUpperCase() || '?'
}
