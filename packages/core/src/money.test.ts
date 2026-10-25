import { describe, expect, it } from 'vitest'

import { formatMinorUnits, parseAmount } from './money'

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
