import { describe, expect, it } from 'vitest'

import {
  computeNextDueDate,
  describeRecurringSchedule,
  normalizedMonthlyMinor,
  recurringDueState,
  type RecurringSchedule,
} from './recurring'

const monthly = (byMonthday: number | null = null, intervalCount = 1): RecurringSchedule => ({
  freq: intervalCount === 1 ? 'monthly' : 'custom',
  intervalUnit: 'month',
  intervalCount,
  byWeekday: null,
  byMonthday,
})

describe('computeNextDueDate', () => {
  it('advances daily and custom N-day schedules', () => {
    expect(
      computeNextDueDate('2026-11-23', {
        freq: 'daily',
        intervalUnit: 'day',
        intervalCount: 1,
        byWeekday: null,
        byMonthday: null,
      }),
    ).toBe('2026-11-24')

    expect(
      computeNextDueDate('2026-11-23', {
        freq: 'custom',
        intervalUnit: 'day',
        intervalCount: 10,
        byWeekday: null,
        byMonthday: null,
      }),
    ).toBe('2026-12-03')
  })

  it('advances weekly with multiple weekdays and wraps across interval weeks', () => {
    // 2026-11-23 is Monday (1)
    const monWedFri: RecurringSchedule = {
      freq: 'weekly',
      intervalUnit: 'week',
      intervalCount: 1,
      byWeekday: [1, 3, 5],
      byMonthday: null,
    }
    expect(computeNextDueDate('2026-11-23', monWedFri)).toBe('2026-11-25') // Wed
    expect(computeNextDueDate('2026-11-25', monWedFri)).toBe('2026-11-27') // Fri
    expect(computeNextDueDate('2026-11-27', monWedFri)).toBe('2026-11-30') // next Mon

    // Every 2 weeks on Mon & Fri
    const biweekly: RecurringSchedule = {
      freq: 'custom',
      intervalUnit: 'week',
      intervalCount: 2,
      byWeekday: [1, 5],
      byMonthday: null,
    }
    expect(computeNextDueDate('2026-11-27', biweekly)).toBe('2026-12-07')
  })

  it('clamps monthly 31st and honors last-day (-1)', () => {
    expect(computeNextDueDate('2026-01-31', monthly(31))).toBe('2026-02-28')
    expect(computeNextDueDate('2026-02-28', monthly(31))).toBe('2026-03-31')
    expect(computeNextDueDate('2028-01-31', monthly(-1))).toBe('2028-02-29') // leap year
    expect(computeNextDueDate('2028-02-29', monthly(-1))).toBe('2028-03-31')
    expect(computeNextDueDate('2026-11-15', monthly(15, 3))).toBe('2027-02-15')
  })

  it('clamps yearly leap day cleanly', () => {
    const yearly: RecurringSchedule = {
      freq: 'yearly',
      intervalUnit: 'year',
      intervalCount: 1,
      byWeekday: null,
      byMonthday: null,
    }
    expect(computeNextDueDate('2028-02-29', yearly)).toBe('2029-02-28')
  })
})

describe('recurringDueState', () => {
  const base = {
    remindDaysBefore: 3,
    pausedAt: null,
    endsAt: null,
    remainingOccurrences: null,
  }

  it('classifies overdue, due today, due soon, upcoming, paused, and ended', () => {
    expect(recurringDueState({ ...base, nextDueDate: '2026-11-20' }, '2026-11-23')).toEqual({
      state: 'overdue',
      daysDelta: -3,
      label: 'Overdue 3 days',
    })
    expect(recurringDueState({ ...base, nextDueDate: '2026-11-23' }, '2026-11-23').state).toBe(
      'due_today',
    )
    expect(recurringDueState({ ...base, nextDueDate: '2026-11-24' }, '2026-11-23').label).toBe(
      'Due tomorrow',
    )
    expect(recurringDueState({ ...base, nextDueDate: '2026-12-15' }, '2026-11-23').state).toBe(
      'upcoming',
    )
    expect(
      recurringDueState(
        { ...base, nextDueDate: '2026-11-23', pausedAt: '2026-11-20T00:00:00Z' },
        '2026-11-23',
      ).state,
    ).toBe('paused')
    expect(
      recurringDueState(
        { ...base, nextDueDate: '2026-11-25', remainingOccurrences: 0 },
        '2026-11-23',
      ).state,
    ).toBe('ended')
  })
})

describe('normalizedMonthlyMinor', () => {
  it('computes exact integer monthly equivalents without floats', () => {
    expect(normalizedMonthlyMinor(1500_00n, monthly(1))).toBe(1500_00n)
    expect(
      normalizedMonthlyMinor(12000_00n, {
        freq: 'yearly',
        intervalUnit: 'year',
        intervalCount: 1,
        byWeekday: null,
        byMonthday: null,
      }),
    ).toBe(1000_00n)
    expect(
      normalizedMonthlyMinor(100_00n, {
        freq: 'daily',
        intervalUnit: 'day',
        intervalCount: 1,
        byWeekday: null,
        byMonthday: null,
      }),
    ).toBe(3000_00n)
  })
})

describe('describeRecurringSchedule', () => {
  it('produces concise labels', () => {
    expect(describeRecurringSchedule(monthly(1))).toBe('Every month on the 1st')
    expect(describeRecurringSchedule(monthly(-1))).toBe('Last day of every month')
    expect(
      describeRecurringSchedule({
        freq: 'weekly',
        intervalUnit: 'week',
        intervalCount: 1,
        byWeekday: [1, 3, 5],
        byMonthday: null,
      }),
    ).toBe('Every Mon, Wed, Fri')
  })
})
