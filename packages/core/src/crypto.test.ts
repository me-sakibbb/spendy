import { describe, expect, it } from 'vitest'

import {
  addHoldingFormSchema,
  addStockHoldingFormSchema,
  convertAssetAmount,
  divideRates,
  estimateTradeRealizedPnl,
  formatPnlPercent,
  formatRate,
  holdingMetrics,
  isValidPositiveRate,
  summarizeCryptoPortfolio,
  tradeFormSchema,
  type CryptoHolding,
} from './crypto'
import type { Rates } from './net-worth'

const RATES: Rates = {
  usdBdt: '120',
  pricesUsdt: {
    BTC: '60000',
    ETH: '3000',
    DOGE: '0.15',
  },
}

describe('rate helpers (F33, F35)', () => {
  it('validates positive decimal rates', () => {
    expect(isValidPositiveRate('122.45')).toBe(true)
    expect(isValidPositiveRate('0.000125')).toBe(true)
    expect(isValidPositiveRate('0')).toBe(false)
    expect(isValidPositiveRate('0.00')).toBe(false)
    expect(isValidPositiveRate('-5')).toBe(false)
    expect(isValidPositiveRate('abc')).toBe(false)
    expect(isValidPositiveRate('')).toBe(false)
  })

  it('divides decimal rates exactly without floats', () => {
    expect(divideRates('7200000', '120', 4)).toBe('60000')
    expect(divideRates('1', '120', 6)).toBe('0.008333')
    expect(divideRates('10', '0', 4)).toBeNull()
  })

  it('formats rates cleanly while keeping precision for sub-1 coins', () => {
    expect(formatRate('122.450000000000', 2)).toBe('122.45')
    expect(formatRate('120.0000', 2)).toBe('120')
    expect(formatRate('0.1542000', 2)).toBe('0.1542')
  })

  it('formats signed P&L percentages', () => {
    expect(formatPnlPercent(12_000_00n, 100_000_00n)).toBe('+12.00%')
    expect(formatPnlPercent(-4_500_00n, 100_000_00n)).toBe('-4.50%')
    expect(formatPnlPercent(0n, 100_000_00n)).toBe('0.00%')
    expect(formatPnlPercent(500n, 0n)).toBeNull()
  })
})

describe('holdingMetrics & portfolio summary (F33, F34)', () => {
  const btcHolding: CryptoHolding = {
    accountId: 'acc-1',
    asset: 'BTC',
    name: 'Bitcoin',
    scale: 8,
    // 0.05 BTC
    balance: 5_000_000n,
    // Bought at $50,000 * ৳120 = ৳60,00,000/BTC -> 0.05 BTC = ৳3,00,000.00
    costBase: 300_000_00n,
  }

  it('computes live value, average cost and unrealized P&L in BDT and USDT', () => {
    const m = holdingMetrics(btcHolding, RATES)
    // Live: 0.05 * 60,000 * 120 = ৳3,60,000.00
    expect(m.currentValueBase).toBe(360_000_00n)
    expect(m.unrealizedPnlBase).toBe(60_000_00n)
    expect(m.unrealizedPnlPct).toBe('+20.00%')
    expect(m.avgCostBasePerUnit).toBe('6000000')
    expect(m.avgCostUsdtPerUnit).toBe('50000')
    expect(m.unitPriceUsdt).toBe('60000')
    expect(m.missingRate).toBe(false)
  })

  it('uses Binance usdtBdt for crypto while keeping usdBdt for USD fiat', () => {
    const dualRates: Rates = {
      usdBdt: '124.39',
      usdtBdt: '124.63',
      pricesUsdt: { BTC: '60000' },
    }
    const usdt: CryptoHolding = {
      accountId: 'acc-1',
      asset: 'USDT',
      name: 'Tether',
      scale: 6,
      balance: 100_000_000n, // 100 USDT
      costBase: 12_463_00n,
    }
    const m = holdingMetrics(usdt, dualRates)
    expect(m.currentValueBase).toBe(12_463_00n)
    expect(m.unitPriceBase).toBe('124.63')
    expect(m.unrealizedPnlBase).toBeNull()
    expect(m.unrealizedPnlPct).toBeNull()
    expect(m.avgCostBasePerUnit).toBeNull()
    expect(m.avgCostUsdtPerUnit).toBeNull()
  })

  it('flags missing rates cleanly without throwing', () => {
    const unknown: CryptoHolding = {
      accountId: 'acc-1',
      asset: 'XYZ',
      name: 'Unknown',
      scale: 8,
      balance: 100_000_000n,
      costBase: 10_000_00n,
    }
    const m = holdingMetrics(unknown, RATES)
    expect(m.currentValueBase).toBeNull()
    expect(m.unrealizedPnlBase).toBeNull()
    expect(m.missingRate).toBe(true)
  })

  it('summarizes multi-coin portfolio while excluding USDT stablecoin from P&L', () => {
    const usdtHolding: CryptoHolding = {
      accountId: 'acc-1',
      asset: 'USDT',
      name: 'Tether',
      scale: 6,
      balance: 500_000_000n, // 500 USDT -> ৳60,000
      costBase: 58_000_00n,
    }
    const summary = summarizeCryptoPortfolio([btcHolding, usdtHolding], RATES)
    expect(summary.totalValueBase).toBe(420_000_00n)
    expect(summary.totalCostBase).toBe(300_000_00n)
    expect(summary.unrealizedPnlBase).toBe(60_000_00n)
    expect(summary.unrealizedPnlPct).toBe('+20.00%')
    expect(summary.missingRates).toEqual([])

    const usdtOnly = summarizeCryptoPortfolio([usdtHolding], RATES)
    expect(usdtOnly.totalValueBase).toBe(60_000_00n)
    expect(usdtOnly.valuedCostBase).toBe(0n)
    expect(usdtOnly.unrealizedPnlBase).toBe(0n)
    expect(usdtOnly.unrealizedPnlPct).toBeNull()
  })
})

describe('estimateTradeRealizedPnl & convertAssetAmount (F34, F36)', () => {
  it('computes exact proportional realized P&L on partial sells', () => {
    // Hold 0.1 BTC bought for ৳6,00,000. Sell 0.025 BTC (25%) for ৳1,80,000.
    // Removed cost = ৳1,50,000 -> realized P&L = +৳30,000.
    const res = estimateTradeRealizedPnl({
      holdingBalance: 10_000_000n,
      holdingCostBase: 600_000_00n,
      sellQty: 2_500_000n,
      proceedsBase: 180_000_00n,
    })
    expect(res).toEqual({
      removedCostBase: 150_000_00n,
      realizedPnlBase: 30_000_00n,
    })
  })

  it('clamps removed cost to holdingCostBase on oversell', () => {
    const res = estimateTradeRealizedPnl({
      holdingBalance: 1_000_000n,
      holdingCostBase: 50_000_00n,
      sellQty: 2_000_000n,
      proceedsBase: 120_000_00n,
    })
    expect(res).toEqual({
      removedCostBase: 50_000_00n,
      realizedPnlBase: 70_000_00n,
    })
  })

  it('converts crypto-to-crypto directly via USDT without FX round-trip drift', () => {
    // 1 BTC ($60,000) -> 20 ETH ($3,000)
    const ethMinor = convertAssetAmount({
      amount: 100_000_000n,
      fromAsset: 'BTC',
      fromScale: 8,
      toAsset: 'ETH',
      toScale: 8,
      rates: RATES,
    })
    expect(ethMinor).toBe(2_000_000_000n)
  })

  it('converts BDT to USDT at live FX rate', () => {
    // ৳12,000 -> 100 USDT (scale 6)
    const usdtMinor = convertAssetAmount({
      amount: 12_000_00n,
      fromAsset: 'BDT',
      fromScale: 2,
      toAsset: 'USDT',
      toScale: 6,
      rates: RATES,
    })
    expect(usdtMinor).toBe(100_000_000n)
  })
})

describe('crypto Zod schemas (F33, F36)', () => {
  const acc1 = '11111111-1111-4111-8111-111111111111'
  const acc2 = '22222222-2222-4222-8222-222222222222'

  it('rejects converting the same asset within the same account', () => {
    const result = tradeFormSchema.safeParse({
      fromAccountId: acc1,
      fromAsset: 'BTC',
      toAccountId: acc1,
      toAsset: 'BTC',
      amount: '0.01',
      receivedAmount: '0.01',
      fee: '',
      occurredAt: new Date(),
      note: '',
      fromRate: '',
      toRate: '',
    })
    expect(result.success).toBe(false)
  })

  it('accepts same-account coin swap and cross-account fiat-to-crypto', () => {
    const swap = tradeFormSchema.safeParse({
      fromAccountId: acc1,
      fromAsset: 'USDT',
      toAccountId: acc1,
      toAsset: 'BTC',
      amount: '600',
      receivedAmount: '0.01',
      fee: '0.6',
      occurredAt: new Date(),
      note: 'Spot buy',
      fromRate: '',
      toRate: '',
    })
    expect(swap.success).toBe(true)

    const fiatBuy = tradeFormSchema.safeParse({
      fromAccountId: acc2,
      fromAsset: 'BDT',
      toAccountId: acc1,
      toAsset: 'USDT',
      amount: '12500',
      receivedAmount: '100',
      fee: '',
      occurredAt: new Date(),
      note: 'P2P',
      fromRate: '',
      toRate: '',
    })
    expect(fiatBuy.success).toBe(true)
  })

  it('validates addHoldingFormSchema and addStockHoldingFormSchema', () => {
    expect(
      addHoldingFormSchema.safeParse({
        asset: 'BTC',
        quantity: '0.05',
        costCurrency: 'USDT',
        avgBuyPrice: '61000',
        note: 'Initial holding',
      }).success,
    ).toBe(true)

    expect(
      addStockHoldingFormSchema.safeParse({
        asset: 'US:AAPL',
        quantity: '2.5',
        costCurrency: 'USD',
        avgBuyPrice: '310',
        note: 'IBKR',
      }).success,
    ).toBe(true)
  })

  it('values US (USD) and DSE (BDT) stock holdings with exact P&L and direct conversions', () => {
    const stockRates: Rates = {
      usdBdt: '120',
      pricesUsdt: {},
      stockPrices: {
        'US:AAPL': { price: '200', currency: 'USD' },
        'DSE:GP': { price: '250', currency: 'BDT' },
      },
    }
    const aapl: CryptoHolding = {
      accountId: 'stock-1',
      asset: 'US:AAPL',
      name: 'Apple Inc.',
      scale: 4,
      balance: 10_0000n, // 10 shares
      costBase: 200_000_00n, // ৳2,00,000
    }
    const gp: CryptoHolding = {
      accountId: 'stock-1',
      asset: 'DSE:GP',
      name: 'Grameenphone Ltd.',
      scale: 2,
      balance: 100_00n, // 100 shares
      costBase: 20_000_00n, // ৳20,000
    }

    const aaplMetrics = holdingMetrics(aapl, stockRates)
    // 10 * $200 * ৳120 = ৳2,40,000 -> +৳40,000 (+20%)
    expect(aaplMetrics.currentValueBase).toBe(240_000_00n)
    expect(aaplMetrics.unrealizedPnlBase).toBe(40_000_00n)
    expect(aaplMetrics.unrealizedPnlPct).toBe('+20.00%')
    expect(aaplMetrics.quoteCurrency).toBe('USD')
    expect(aaplMetrics.unitPriceQuote).toBe('200')

    const gpMetrics = holdingMetrics(gp, stockRates)
    // 100 * ৳250 = ৳25,000 -> +৳5,000 (+25%)
    expect(gpMetrics.currentValueBase).toBe(25_000_00n)
    expect(gpMetrics.unrealizedPnlBase).toBe(5_000_00n)
    expect(gpMetrics.unrealizedPnlPct).toBe('+25.00%')
    expect(gpMetrics.quoteCurrency).toBe('BDT')

    // $1,000 -> 5 AAPL (scale 4)
    expect(
      convertAssetAmount({
        amount: 1000_00n,
        fromAsset: 'USD',
        fromScale: 2,
        toAsset: 'US:AAPL',
        toScale: 4,
        rates: stockRates,
      }),
    ).toBe(5_0000n)

    // ৳2,500 -> 10 GP (scale 2)
    expect(
      convertAssetAmount({
        amount: 2500_00n,
        fromAsset: 'BDT',
        fromScale: 2,
        toAsset: 'DSE:GP',
        toScale: 2,
        rates: stockRates,
      }),
    ).toBe(10_00n)
  })
})
