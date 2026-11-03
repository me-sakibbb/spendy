import { describe, expect, it } from 'vitest'

import {
  currentMonth,
  dayKey,
  dayStart,
  dayRange,
  formatDayHeading,
  formatDayLabel,
  formatMonthLabel,
  formatTime,
  formatWeekdayShort,
  fromDhakaInput,
  monthRange,
  shiftDay,
  shiftMonth,
  toDhakaInput,
} from './month'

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

describe('days and ranges', () => {
  it('finds the Dhaka day of an instant', () => {
    expect(dayKey('2026-10-28T18:00:00Z')).toBe('2026-10-29')
    expect(dayKey(new Date('2026-10-28T17:59:59Z'))).toBe('2026-10-28')
  })

  it('gives a month as Dhaka-midnight bounds', () => {
    expect(monthRange('2026-12')).toEqual({
      start: '2026-11-30T18:00:00.000Z',
      end: '2026-12-31T18:00:00.000Z',
    })
  })

  it('gives an inclusive day range', () => {
    expect(dayRange('2026-10-01', '2026-10-31')).toEqual(monthRange('2026-10'))
    expect(dayRange('2026-10-29', '2026-10-29')).toEqual({
      start: '2026-10-28T18:00:00.000Z',
      end: '2026-10-29T18:00:00.000Z',
    })
  })

  it('labels day headings', () => {
    const now = new Date('2026-10-29T04:00:00Z')
    expect(formatDayHeading('2026-10-29', now)).toBe('Today')
    expect(formatDayHeading('2026-10-28', now)).toBe('Yesterday')
    expect(formatDayHeading('2026-10-25', now)).toBe('Sun, 25 Oct')
    expect(formatDayHeading('2025-10-25', now)).toBe('Sat, 25 Oct 2025')
  })

  it('formats Dhaka time on a 12-hour clock', () => {
    expect(formatTime('2026-10-29T08:05:00Z')).toBe('2:05 PM')
    expect(formatTime('2026-10-28T18:00:00Z')).toBe('12:00 AM')
    expect(formatTime('2026-10-29T06:00:00Z')).toBe('12:00 PM')
  })
})

describe('Dhaka input values', () => {
  it('round-trips datetime-local values in Dhaka time', () => {
    const at = new Date('2026-10-29T08:05:00Z')
    expect(toDhakaInput(at)).toBe('2026-10-29T14:05')
    expect(fromDhakaInput('2026-10-29T14:05')?.toISOString()).toBe('2026-10-29T08:05:00.000Z')
    expect(fromDhakaInput('nope')).toBeNull()
  })

  it('gives the start of a day', () => {
    expect(dayStart('2026-10-29').toISOString()).toBe('2026-10-28T18:00:00.000Z')
  })
})

describe('shiftDay', () => {
  it('crosses month and year boundaries both ways', () => {
    expect(shiftDay('2026-11-03', -6)).toBe('2026-10-28')
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftDay('2028-03-01', -1)).toBe('2028-02-29')
  })
})

describe('formatWeekdayShort', () => {
  it('names the calendar day', () => {
    expect(formatWeekdayShort('2026-11-03')).toBe('Tue')
  })
})
