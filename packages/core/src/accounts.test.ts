import { describe, expect, it } from 'vitest'

import { accountFormSchema, isPortfolioAccount, nextAccountName, reconcileSchema } from './accounts'

describe('nextAccountName', () => {
  it('replaces an empty name or the previous default', () => {
    expect(nextAccountName('', 'bKash', 'Nagad')).toBe('Nagad')
    expect(nextAccountName('  ', 'bKash', 'Nagad')).toBe('Nagad')
    expect(nextAccountName('bKash', 'bKash', 'Nagad')).toBe('Nagad')
  })

  it('keeps a name the user typed', () => {
    expect(nextAccountName('Pocket money', 'bKash', 'Nagad')).toBe('Pocket money')
  })
})

describe('accountFormSchema', () => {
  const custom = {
    templateId: null,
    name: ' Savings ',
    type: 'bank',
    asset: 'USD',
    icon: 'landmark',
    color: '#3B82F6',
    openingBalance: '1,250.50',
    isLiquid: true,
  }

  it('accepts a custom account and trims the name', () => {
    expect(accountFormSchema.parse(custom).name).toBe('Savings')
  })

  it('accepts virtual_card and transit_card as custom account types', () => {
    expect(
      accountFormSchema.safeParse({ ...custom, type: 'virtual_card', asset: 'USD' }).success,
    ).toBe(true)
    expect(
      accountFormSchema.safeParse({ ...custom, type: 'transit_card', asset: 'BDT' }).success,
    ).toBe(true)
  })

  it('rejects crypto exchanges, stock brokers, crypto assets and bad colors for custom accounts', () => {
    expect(accountFormSchema.safeParse({ ...custom, type: 'crypto_exchange' }).success).toBe(false)
    expect(accountFormSchema.safeParse({ ...custom, type: 'stock_broker' }).success).toBe(false)
    expect(accountFormSchema.safeParse({ ...custom, asset: 'USDT' }).success).toBe(false)
    expect(accountFormSchema.safeParse({ ...custom, color: 'red' }).success).toBe(false)
  })
})

describe('reconcileSchema', () => {
  it('requires an amount', () => {
    expect(reconcileSchema.safeParse({ actualBalance: '', note: '' }).success).toBe(false)
    expect(reconcileSchema.safeParse({ actualBalance: '0', note: '' }).success).toBe(true)
  })
})

describe('isPortfolioAccount', () => {
  it('identifies crypto_exchange and stock_broker as portfolio accounts', () => {
    expect(isPortfolioAccount('crypto_exchange')).toBe(true)
    expect(isPortfolioAccount('stock_broker')).toBe(true)
    expect(isPortfolioAccount('bank')).toBe(false)
    expect(isPortfolioAccount('virtual_card')).toBe(false)
    expect(isPortfolioAccount('cash')).toBe(false)
  })
})
