/** All day/month boundaries (budgets, safe-to-spend, reports) are computed in this zone. */
export const APP_TIMEZONE = 'Asia/Dhaka'

export const BASE_CURRENCY = 'BDT'

/**
 * Money is stored as bigint minor units (T1). `scale` is the number of decimal
 * places one major unit is split into, e.g. 12.50 BDT is stored as 1250n.
 */
export const FIAT_CURRENCIES = {
  BDT: { scale: 2 },
  USD: { scale: 2 },
} as const

export type FiatCurrency = keyof typeof FIAT_CURRENCIES
