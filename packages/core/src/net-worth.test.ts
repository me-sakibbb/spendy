import { describe, expect, it } from 'vitest'

import { baseRate, netWorth, type Holding, type Rates } from './net-worth'

const rates: Rates = { usdBdt: '122.45', pricesUsdt: { BTC: '65000.5' } }

const holding = (over: Partial<Holding> & Pick<Holding, 'accountId'>): Holding => ({
  asset: 'BDT',
  scale: 2,
  balance: 0n,
  counted: true,
  ...over,
})

describe('baseRate', () => {
  it('values BDT at 1, USD and USDT at the USD rate, coins through USDT', () => {
    expect(baseRate('BDT', rates)).toBe('1')
    expect(baseRate('USD', rates)).toBe('122.45')
    expect(baseRate('USDT', rates)).toBe('122.45')
    expect(baseRate('BTC', rates)).toBe('7959311.225000000000')
  })

  it('returns null without a cached rate', () => {
    expect(baseRate('USD', { usdBdt: null, pricesUsdt: {} })).toBeNull()
    expect(baseRate('ETH', rates)).toBeNull()
    expect(baseRate('BDT', { usdBdt: null, pricesUsdt: {} })).toBe('1')
  })
})

describe('netWorth', () => {
  it('sums BDT, USD, USDT and BTC holdings in poisha', () => {
    const result = netWorth({
      rates,
      holdings: [
        holding({ accountId: 'cash', balance: 125050n }),
        holding({ accountId: 'usd', asset: 'USD', balance: 1000n }),
        holding({ accountId: 'binance', asset: 'USDT', scale: 6, balance: 1500000n }),
        holding({ accountId: 'binance', asset: 'BTC', scale: 8, balance: 100000n }),
      ],
    })
    // 1250.50 + 1224.50 + 183.68 + 0.001 BTC (7959.311225 -> 7959.31)
    expect(result.byAccount.get('cash')).toBe(125050n)
    expect(result.byAccount.get('usd')).toBe(122450n)
    expect(result.byAccount.get('binance')).toBe(18368n + 795931n)
    expect(result.total).toBe(125050n + 122450n + 18368n + 795931n)
    expect(result.missingRates).toEqual([])
  })

  it('leaves out archived or excluded accounts but still values them', () => {
    const result = netWorth({
      rates,
      holdings: [
        holding({ accountId: 'a', balance: 1000n }),
        holding({ accountId: 'archived', balance: 5000n, counted: false }),
      ],
    })
    expect(result.total).toBe(1000n)
    expect(result.byAccount.get('archived')).toBe(5000n)
  })

  it('adds receivables and subtracts payables', () => {
    const result = netWorth({
      rates,
      holdings: [holding({ accountId: 'a', balance: 10000n })],
      receivables: 2500n,
      payables: 4000n,
    })
    expect(result.total).toBe(8500n)
  })

  it('reports assets without a rate and keeps a partial total', () => {
    const result = netWorth({
      rates: { usdBdt: null, pricesUsdt: {} },
      holdings: [
        holding({ accountId: 'a', balance: 1000n }),
        holding({ accountId: 'usd', asset: 'USD', balance: 500n }),
        holding({ accountId: 'gone', asset: 'USD', balance: 500n, counted: false }),
      ],
    })
    expect(result.total).toBe(1000n)
    expect(result.byAccount.get('usd')).toBeNull()
    expect(result.missingRates).toEqual(['USD'])
  })
})
