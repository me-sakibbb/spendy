import { describe, expect, it } from 'vitest'

import { currentMonth, formatDayLabel, formatMonthLabel, shiftMonth } from './month'

describe('currentMonth', () => {
  it('uses Dhaka time, not UTC', () => {
    // 2026-10-31 19:00 UTC is already 1 November 01:00 in Dhaka.
    expect(currentMonth(new Date('2026-10-31T19:00:00Z'))).toBe('2026-11')
    expect(currentMonth(new Date('2026-10-31T17:59:59Z'))).toBe('2026-10')
  })
})

describe('shiftMonth', () => {
  it('crosses year boundaries both ways', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-10', -22)).toBe('2024-12')
    expect(shiftMonth('2026-10', 0)).toBe('2026-10')
  })
})

describe('labels', () => {
  it('formats a month', () => {
    expect(formatMonthLabel('2026-10')).toBe('October 2026')
  })

  it('formats today in Dhaka', () => {
    expect(formatDayLabel(new Date('2026-10-24T18:30:00Z'))).toBe('Sun, 25 Oct')
  })
})
