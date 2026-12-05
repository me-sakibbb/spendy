import { describe, expect, it } from 'vitest'

import {
  applyAmountKey,
  assetMarket,
  convertMinor,
  convertMinorInverse,
  convertOneToOneMinor,
  displayAssetCode,
  formatMinorUnits,
  formatMoney,
  formatOneToOneTransferAmount,
  formatTypedAmount,
  impliedRate,
  isUsdStablecoinPair,
  multiplyRates,
  parseAmount,
  toTypedAmount,
  type AmountKey,
} from './money'

describe('parseAmount', () => {
  it('converts whole and decimal amounts to minor units', () => {
    expect(parseAmount('1250', 2)).toBe(125000n)
    expect(parseAmount('1250.5', 2)).toBe(125050n)
    expect(parseAmount('0.01', 2)).toBe(1n)
    expect(parseAmount('12.', 2)).toBe(1200n)
  })

  it('ignores thousands separators and spaces', () => {
    expect(parseAmount(' 1,250,000.75 ', 2)).toBe(125000075n)
  })

  it('stays exact beyond the float range', () => {
    expect(parseAmount('92233720368547758.07', 2)).toBe(9223372036854775807n)
    expect(parseAmount('0.12345678', 8)).toBe(12345678n)
  })

  it('rejects more decimals than the scale allows', () => {
    expect(parseAmount('1.234', 2)).toBeNull()
    expect(parseAmount('1.5', 0)).toBeNull()
  })

  it('rejects anything that is not a plain non-negative amount', () => {
    for (const input of ['', ' ', '-5', 'abc', '1e5', '.5', '1.2.3', '৳100']) {
      expect(parseAmount(input, 2)).toBeNull()
    }
  })
})

describe('formatMinorUnits', () => {
  it('formats minor units at the given scale', () => {
    expect(formatMinorUnits(125050n, 2)).toBe('1250.50')
    expect(formatMinorUnits(1n, 2)).toBe('0.01')
    expect(formatMinorUnits(0n, 8)).toBe('0.00000000')
    expect(formatMinorUnits(-1500n, 2)).toBe('-15.00')
    expect(formatMinorUnits(42n, 0)).toBe('42')
  })

  it('round-trips with parseAmount', () => {
    expect(parseAmount(formatMinorUnits(9876543210n, 6), 6)).toBe(9876543210n)
  })
})

describe('convertMinor', () => {
  it('converts across scales with an exact decimal rate', () => {
    // $10.00 at 122.45 BDT/USD = ৳1224.50
    expect(convertMinor(1000n, 2, '122.45', 2)).toBe(122450n)
    // 1.5 USDT (scale 6) at 122.45 = ৳183.675 -> ৳183.68
    expect(convertMinor(1500000n, 6, '122.45', 2)).toBe(18368n)
    expect(convertMinor(0n, 8, '65000.5', 2)).toBe(0n)
  })

  it('rounds half away from zero, like Postgres round(numeric)', () => {
    expect(convertMinor(1n, 2, '0.5', 2)).toBe(1n)
    expect(convertMinor(-1n, 2, '0.5', 2)).toBe(-1n)
    expect(convertMinor(-25050n, 2, '1', 2)).toBe(-25050n)
  })

  it('rejects malformed rates', () => {
    expect(() => convertMinor(1n, 2, '1e3', 2)).toThrow()
    expect(() => convertMinor(1n, 2, '-1', 2)).toThrow()
  })
})

describe('multiplyRates', () => {
  it('multiplies decimal strings exactly', () => {
    expect(multiplyRates('65000.5', '122.45')).toBe('7959311.225000000000')
    expect(multiplyRates('0.1', '0.2')).toBe('0.020000000000')
  })
})

describe('formatMoney', () => {
  it('uses lakh/crore grouping for BDT', () => {
    expect(formatMoney(125000050n, 'BDT', 2)).toBe('৳12,50,000.50')
    expect(formatMoney(1234567890n, 'BDT', 2)).toBe('৳1,23,45,678.90')
    expect(formatMoney(99900n, 'BDT', 2)).toBe('৳999.00')
    expect(formatMoney(0n, 'BDT', 2)).toBe('৳0.00')
  })

  it('uses international grouping for USD and crypto', () => {
    expect(formatMoney(125000000n, 'USD', 2)).toBe('$1,250,000.00')
    expect(formatMoney(1500000n, 'USDT', 6)).toBe('1.50 USDT')
    expect(formatMoney(150000n, 'BTC', 8)).toBe('0.0015 BTC')
    expect(formatMoney(123456789012n, 'BTC', 8)).toBe('1,234.56789012 BTC')
  })

  it('puts the sign before the symbol', () => {
    expect(formatMoney(-25050n, 'BDT', 2)).toBe('-৳250.50')
    expect(formatMoney(-1000000n, 'USDT', 6)).toBe('-1.00 USDT')
  })

  it('formats US and DSE stocks cleanly without market prefixes or trailing zeros', () => {
    expect(displayAssetCode('US:AAPL')).toBe('AAPL')
    expect(displayAssetCode('DSE:GP')).toBe('GP')
    expect(displayAssetCode('BTC')).toBe('BTC')
    expect(assetMarket('US:AAPL')).toBe('US')
    expect(assetMarket('DSE:GP')).toBe('DSE')
    expect(assetMarket('BTC')).toBeNull()
    expect(formatMoney(10_0000n, 'US:AAPL', 4)).toBe('10 AAPL')
    expect(formatMoney(2_5000n, 'US:AAPL', 4)).toBe('2.5 AAPL')
    expect(formatMoney(100_00n, 'DSE:GP', 2)).toBe('100 GP')
  })
})

describe('convertMinorInverse', () => {
  it('divides by the rate, rounding half away from zero', () => {
    // ৳1224.50 at 122.45 BDT/USD = $10.00
    expect(convertMinorInverse(122450n, 2, '122.45', 2)).toBe(1000n)
    // ৳100.00 / 122.45 = $0.8166... -> $0.82
    expect(convertMinorInverse(10000n, 2, '122.45', 2)).toBe(82n)
    expect(convertMinorInverse(-10000n, 2, '122.45', 2)).toBe(-82n)
  })

  it('rejects a zero rate', () => {
    expect(() => convertMinorInverse(1n, 2, '0', 2)).toThrow()
  })
})

describe('applyAmountKey', () => {
  const type = (keys: AmountKey[], scale = 2) =>
    keys.reduce((input, key) => applyAmountKey(input, key, scale), '')

  it('builds a decimal amount', () => {
    expect(type(['1', '2', '5', '0', '.', '5'])).toBe('1250.5')
    expect(type(['.', '5'])).toBe('0.5')
  })

  it('drops leading zeros, extra points and extra decimals', () => {
    expect(type(['0', '0', '7'])).toBe('7')
    expect(type(['1', '.', '.', '2', '3', '4'])).toBe('1.23')
    expect(type(['1', '.', '5'], 0)).toBe('15')
  })

  it('deletes the last character', () => {
    expect(type(['1', '.', '5', 'back', 'back'])).toBe('1')
    expect(applyAmountKey('', 'back', 2)).toBe('')
  })

  it('caps whole digits', () => {
    const keys = Array.from({ length: 20 }, () => '9' as const)
    expect(type(keys)).toHaveLength(15)
  })
})

describe('formatTypedAmount', () => {
  it('groups while typing', () => {
    expect(formatTypedAmount('125000.5', 'BDT')).toBe('৳1,25,000.5')
    expect(formatTypedAmount('', 'USD')).toBe('$0')
    expect(formatTypedAmount('1000.', 'USDT')).toBe('1,000. USDT')
  })
})

describe('toTypedAmount', () => {
  it('drops trailing zeros and the sign', () => {
    expect(toTypedAmount(-125050n, 2)).toBe('1250.5')
    expect(toTypedAmount(125000n, 2)).toBe('1250')
    expect(toTypedAmount(5n, 0)).toBe('5')
  })
})

describe('impliedRate', () => {
  it('gives received major units per sent major unit', () => {
    expect(impliedRate(10000n, 2, 1224500n, 2)).toBe('122.45')
    expect(impliedRate(1224500n, 2, 10000n, 2)).toBe('0.0082')
    expect(impliedRate(10000n, 2, 100000000n, 6)).toBe('1')
    expect(impliedRate(10000n, 2, 1000000n, 2)).toBe('100')
  })

  it('is null without two positive amounts', () => {
    expect(impliedRate(0n, 2, 100n, 2)).toBeNull()
    expect(impliedRate(100n, 2, 0n, 2)).toBeNull()
  })
})

describe('1:1 USD/stablecoin helpers', () => {
  it('detects distinct USD, USDT, and USDC pairs', () => {
    expect(isUsdStablecoinPair('USDT', 'USD')).toBe(true)
    expect(isUsdStablecoinPair('USD', 'USDT')).toBe(true)
    expect(isUsdStablecoinPair('USDC', 'USD')).toBe(true)
    expect(isUsdStablecoinPair('USDT', 'USDC')).toBe(true)
    expect(isUsdStablecoinPair('USD', 'USD')).toBe(false)
    expect(isUsdStablecoinPair('BDT', 'USD')).toBe(false)
    expect(isUsdStablecoinPair('BTC', 'USD')).toBe(false)
  })

  it('converts minor units 1:1 across scales', () => {
    expect(convertOneToOneMinor(10_125600n, 6, 2)).toBe(1013n)
    expect(convertOneToOneMinor(2500n, 2, 6)).toBe(25_000000n)
    expect(convertOneToOneMinor(100n, 2, 2)).toBe(100n)
  })

  it('formats typed 1:1 transfer amounts', () => {
    expect(formatOneToOneTransferAmount('10.1256', 2)).toBe('10.13')
    expect(formatOneToOneTransferAmount('25', 6)).toBe('25')
    expect(formatOneToOneTransferAmount('25.50', 6)).toBe('25.5')
    expect(formatOneToOneTransferAmount('0', 2)).toBe('')
    expect(formatOneToOneTransferAmount('', 2)).toBe('')
  })
})
