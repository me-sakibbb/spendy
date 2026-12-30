import { describe, expect, it } from 'vitest'

import {
  computeNextDueDate,
  computePrevDueDate,
  describeRecurringSchedule,
  normalizedMonthlyMinor,
  recurringDueState,
  recurringOccurrencesInMonth,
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

describe('computePrevDueDate & recurringOccurrencesInMonth', () => {
  it('reverses weekly and monthly schedules', () => {
    const monWedFri: RecurringSchedule = {
      freq: 'weekly',
      intervalUnit: 'week',
      intervalCount: 1,
      byWeekday: [1, 3, 5],
      byMonthday: null,
    }
    expect(computePrevDueDate('2026-11-30', monWedFri)).toBe('2026-11-27')
    expect(computePrevDueDate('2026-11-27', monWedFri)).toBe('2026-11-25')
    expect(computePrevDueDate('2026-03-31', monthly(31))).toBe('2026-02-28')
    expect(computePrevDueDate('2026-01-15', monthly(15))).toBe('2025-12-15')
  })

  it('counts weekly 4x and 5x months accurately', () => {
    // Nov 2026: Mondays are 2, 9, 16, 23, 30 (5 Mondays). Sundays are 1, 8, 15, 22, 29 (5).
    // Tuesdays are 3, 10, 17, 24 (4 Tuesdays).
    const weeklyMon: RecurringSchedule = {
      freq: 'weekly',
      intervalUnit: 'week',
      intervalCount: 1,
      byWeekday: [1],
      byMonthday: null,
    }
    expect(
      recurringOccurrencesInMonth(
        {
          ...weeklyMon,
          nextDueDate: '2026-11-02',
          lastDueDate: null,
          pausedAt: null,
          endsAt: null,
          remainingOccurrences: null,
        },
        '2026-11',
      ),
    ).toBe(5)
    expect(
      recurringOccurrencesInMonth(
        {
          ...weeklyMon,
          byWeekday: [2],
          nextDueDate: '2026-11-03',
          lastDueDate: null,
          pausedAt: null,
          endsAt: null,
          remainingOccurrences: null,
        },
        '2026-11',
      ),
    ).toBe(4)
  })

  it('includes already-posted occurrences in the current month', () => {
    expect(
      recurringOccurrencesInMonth(
        {
          freq: 'weekly',
          intervalUnit: 'week',
          intervalCount: 1,
          byWeekday: [1],
          byMonthday: null,
          nextDueDate: '2026-11-16',
          lastDueDate: '2026-11-09',
          pausedAt: null,
          endsAt: null,
          remainingOccurrences: null,
        },
        '2026-11',
      ),
    ).toBe(5)
  })

  it('respects paused, endsAt, remainingOccurrences, and yearly schedules', () => {
    const base = {
      ...monthly(1),
      nextDueDate: '2026-11-01' as const,
      lastDueDate: null,
      pausedAt: null,
      endsAt: null,
      remainingOccurrences: null,
    }
    expect(
      recurringOccurrencesInMonth({ ...base, pausedAt: '2026-10-01T00:00:00Z' }, '2026-11'),
    ).toBe(0)
    expect(recurringOccurrencesInMonth({ ...base, remainingOccurrences: 0 }, '2026-11')).toBe(0)
    expect(recurringOccurrencesInMonth({ ...base, endsAt: '2026-10-31' }, '2026-11')).toBe(0)
    expect(
      recurringOccurrencesInMonth(
        {
          freq: 'daily',
          intervalUnit: 'day',
          intervalCount: 1,
          byWeekday: null,
          byMonthday: null,
          nextDueDate: '2026-11-01',
          lastDueDate: null,
          pausedAt: null,
          endsAt: '2026-11-10',
          remainingOccurrences: 5,
        },
        '2026-11',
      ),
    ).toBe(5)
    expect(
      recurringOccurrencesInMonth(
        {
          freq: 'yearly',
          intervalUnit: 'year',
          intervalCount: 1,
          byWeekday: null,
          byMonthday: null,
          nextDueDate: '2026-12-15',
          lastDueDate: null,
          pausedAt: null,
          endsAt: null,
          remainingOccurrences: null,
        },
        '2026-11',
      ),
    ).toBe(0)
    expect(
      recurringOccurrencesInMonth(
        {
          freq: 'yearly',
          intervalUnit: 'year',
          intervalCount: 1,
          byWeekday: null,
          byMonthday: null,
          nextDueDate: '2026-12-15',
          lastDueDate: null,
          pausedAt: null,
          endsAt: null,
          remainingOccurrences: null,
        },
        '2026-12',
      ),
    ).toBe(1)
  })
})
