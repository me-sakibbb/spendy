import { describe, expect, it } from 'vitest'

import {
  budgetProgress,
  childBudgetOverflow,
  indexSpending,
  medianOf,
  monthlyLimit,
  monthPace,
  rolloverLeftover,
  roundToStep,
  safeToSpend,
  spentFor,
  suggestBudgets,
  suggestionStep,
  type CategorySpending,
} from './budgets'
import { daysInMonth, daysLeftInMonth, monthDate, monthOfDate, msUntilNextDay } from './month'

const tk = (taka: number) => BigInt(taka) * 100n

const categories = [
  { id: 'food', parentId: null },
  { id: 'groceries', parentId: 'food' },
  { id: 'transport', parentId: null },
]

describe('indexSpending', () => {
  it('counts subcategories inside their parent and in the total', () => {
    const index = indexSpending(
      [
        { categoryId: 'food', spentBase: tk(100) },
        { categoryId: 'groceries', spentBase: tk(250) },
        { categoryId: 'transport', spentBase: tk(40) },
      ],
      categories,
    )
    expect(spentFor(index, 'food')).toBe(tk(350))
    expect(spentFor(index, 'groceries')).toBe(tk(250))
    expect(spentFor(index, null)).toBe(tk(390))
    expect(spentFor(index, 'unknown')).toBe(0n)
  })
})

describe('budgetProgress', () => {
  it('levels at 80% and 100%', () => {
    expect(budgetProgress(tk(1000), tk(799)).level).toBe('ok')
    expect(budgetProgress(tk(1000), tk(800)).level).toBe('warning')
    expect(budgetProgress(tk(1000), tk(1000)).level).toBe('limit')
  })

  it('reports overspend as negative remaining and caps the bar', () => {
    const p = budgetProgress(tk(1000), tk(1250))
    expect(p.remaining).toBe(-tk(250))
    expect(p.percent).toBe(100)
  })

  it('handles a zero or negative limit', () => {
    expect(budgetProgress(0n, 0n)).toMatchObject({ percent: 0, level: 'ok' })
    expect(budgetProgress(-tk(10), tk(1))).toMatchObject({ percent: 100, level: 'limit' })
  })
})

describe('childBudgetOverflow', () => {
  it('is zero when children fit', () => {
    expect(childBudgetOverflow(tk(1000), [tk(400), tk(600)])).toBe(0n)
    expect(childBudgetOverflow(tk(1000), [tk(700), tk(600)])).toBe(tk(300))
  })
})

describe('safeToSpend', () => {
  it('divides what is left by the days left, then subtracts today', () => {
    const s = safeToSpend({
      limit: tk(30_000),
      spentBeforeToday: tk(12_000),
      spentToday: tk(200),
      daysLeft: 15,
    })
    expect(s.dailyAllowance).toBe(tk(1200))
    expect(s.safeToday).toBe(tk(1000))
    expect(s.remainingMonth).toBe(tk(17_800))
    expect(s.tomorrowAllowance).toBe(127_142n) // ৳17,800 / 14, rounded down
  })

  it('shows today’s overspend and a reduced tomorrow', () => {
    const s = safeToSpend({
      limit: tk(3000),
      spentBeforeToday: 0n,
      spentToday: tk(500),
      daysLeft: 10,
    })
    expect(s.safeToday).toBe(-tk(200))
    expect(s.tomorrowAllowance).toBe(tk(2500) / 9n)
  })

  it('has no tomorrow on the last day and rounds negatives down', () => {
    const s = safeToSpend({ limit: 0n, spentBeforeToday: 1n, spentToday: 0n, daysLeft: 1 })
    expect(s.tomorrowAllowance).toBeNull()
    expect(
      safeToSpend({ limit: 0n, spentBeforeToday: 1n, spentToday: 0n, daysLeft: 2 }).dailyAllowance,
    ).toBe(-1n)
  })
})

describe('monthlyLimit', () => {
  it('prefers the overall budget with its rollover', () => {
    expect(
      monthlyLimit([
        { categoryId: null, amountBase: tk(20_000), rolloverBase: tk(500) },
        { categoryId: 'food', amountBase: tk(8000), rolloverBase: 0n },
      ]),
    ).toBe(tk(20_500))
  })

  it('sums both top-level and subcategory budgets with rollover', () => {
    expect(
      monthlyLimit([
        { categoryId: 'food', amountBase: tk(8000), rolloverBase: -tk(300) },
        { categoryId: 'groceries', amountBase: tk(5000), rolloverBase: 0n },
        { categoryId: 'transport', amountBase: tk(2000), rolloverBase: 0n },
      ]),
    ).toBe(tk(14_700))
  })

  it('sums subcategory-only budgets when no top-level category has a budget', () => {
    expect(
      monthlyLimit([
        { categoryId: 'groceries', amountBase: tk(5000), rolloverBase: tk(200) },
        { categoryId: 'dining', amountBase: tk(3000), rolloverBase: 0n },
      ]),
    ).toBe(tk(8200))
    expect(monthlyLimit([])).toBeNull()
  })
})

describe('rolloverLeftover', () => {
  it('is the limit minus spending, negative when overspent', () => {
    const index = indexSpending([{ categoryId: 'food', spentBase: tk(5700) }], categories)
    expect(
      rolloverLeftover({ categoryId: 'food', amountBase: tk(8000), rolloverBase: 0n }, index),
    ).toBe(tk(2300))
    expect(
      rolloverLeftover({ categoryId: 'food', amountBase: tk(5000), rolloverBase: 0n }, index),
    ).toBe(-tk(700))
  })
})

describe('suggestions', () => {
  it('picks a step by size and rounds half up, never to zero', () => {
    expect(suggestionStep(tk(1999))).toBe(tk(50))
    expect(suggestionStep(tk(2000))).toBe(tk(100))
    expect(suggestionStep(tk(10_000))).toBe(tk(500))
    expect(roundToStep(tk(1225), tk(50))).toBe(tk(1250))
    expect(roundToStep(tk(1224), tk(50))).toBe(tk(1200))
    expect(roundToStep(tk(10), tk(50))).toBe(tk(50))
  })

  it('takes the median', () => {
    expect(medianOf([3n, 1n, 2n])).toBe(2n)
    expect(medianOf([1n, 2n, 3n, 4n])).toBe(3n)
    expect(medianOf([])).toBe(0n)
  })

  const row = (month: CategorySpending['month'], categoryId: string, taka: number) => ({
    month,
    categoryId,
    spentBase: tk(taka),
  })

  it('uses complete months from the first one with spending, zeros included', () => {
    const suggestions = suggestBudgets({
      month: '2026-11',
      history: [
        row('2026-08', 'food', 6000),
        row('2026-09', 'groceries', 7000),
        row('2026-10', 'food', 8000),
        row('2026-10', 'transport', 900),
        row('2026-11', 'food', 99_999), // the target month itself is ignored
      ],
      categories,
    })
    expect(suggestions).toEqual([
      { categoryId: null, amountBase: tk(7000), months: 3 },
      { categoryId: 'food', amountBase: tk(7000), months: 3 },
      // transport: median of 0, 0, 900 is 0, so no suggestion
    ])
  })

  it('looks back at most 6 months and skips archived categories', () => {
    const suggestions = suggestBudgets({
      month: '2026-11',
      history: [row('2026-01', 'food', 100_000), row('2026-10', 'transport', 1234)],
      categories: [...categories, { id: 'old', parentId: null, archived: true }],
    })
    expect(suggestions).toEqual([
      { categoryId: null, amountBase: tk(1250), months: 1 },
      { categoryId: 'transport', amountBase: tk(1250), months: 1 },
    ])
  })

  it('suggests nothing without history', () => {
    expect(suggestBudgets({ month: '2026-11', history: [], categories })).toEqual([])
  })
})

describe('month helpers for budgets', () => {
  it('counts days and days left in Dhaka', () => {
    expect(daysInMonth('2026-11')).toBe(30)
    expect(daysInMonth('2028-02')).toBe(29)
    // 2026-11-30 18:30 UTC is already 1 December in Dhaka: 31 days left, today included.
    expect(daysLeftInMonth(new Date('2026-11-30T18:30:00Z'))).toBe(31)
    expect(daysLeftInMonth(new Date('2026-11-30T17:00:00Z'))).toBe(1)
  })

  it('converts months to SQL dates and back', () => {
    expect(monthDate('2026-11')).toBe('2026-11-01')
    expect(monthOfDate('2026-11-01')).toBe('2026-11')
  })

  it('times the next Dhaka midnight', () => {
    // 17:00 UTC = 23:00 in Dhaka, one hour to midnight.
    expect(msUntilNextDay(new Date('2026-11-03T17:00:00Z'))).toBe(60 * 60 * 1000)
  })
})

describe('monthPace', () => {
  it('compares spending with an even pace through the end of today', () => {
    // 3 Nov of 30 days: 3 days elapsed, expected 3/30 of ৳30,000.
    const p = monthPace({ limit: tk(30_000), spent: tk(2_000), daysInMonth: 30, daysLeft: 28 })
    expect(p.expected).toBe(tk(3_000))
    expect(p.delta).toBe(tk(1_000))
    expect(p.elapsedPercent).toBe(10)
  })

  it('goes negative when over pace and rounds expected down', () => {
    const p = monthPace({ limit: 100n, spent: 50n, daysInMonth: 30, daysLeft: 30 })
    expect(p.expected).toBe(3n)
    expect(p.delta).toBe(-47n)
  })

  it('reaches the full limit on the last day', () => {
    const p = monthPace({ limit: tk(9_000), spent: 0n, daysInMonth: 31, daysLeft: 1 })
    expect(p.expected).toBe(tk(9_000))
    expect(p.elapsedPercent).toBe(100)
  })
})
