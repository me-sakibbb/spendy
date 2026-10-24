import { describe, expect, it } from 'vitest'

import { BASE_CURRENCY, FIAT_CURRENCIES } from './constants'

describe('constants', () => {
  it('base currency is a supported fiat currency', () => {
    expect(FIAT_CURRENCIES[BASE_CURRENCY].scale).toBe(2)
  })
})
