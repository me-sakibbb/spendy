import { describe, expect, it } from 'vitest'

import { formatBdtCompact, formatSignedBdtWhole } from './bdt'
import {
  cashFlowSeries,
  categoryBreakdown,
  cleanInsight,
  buildInsightInput,
  comparisonTotals,
  comparisonWindow,
  dailySpendColor,
  dailySpendingGrid,
  donutSlices,
  flowOf,
  INSIGHT_MAX_LENGTH,
  insightPrompt,
  largestTransactions,
  monthFlow,
  percentChange,
  recordedNetWorthSeries,
  rollUpDays,
  ruleInsight,
  spendingPulse,
  type CategoryTotal,
  type InsightInput,
} from './reports'

const tk = (taka: number) => BigInt(taka) * 100n

const categories = [
  { id: 'food', parentId: null },
  { id: 'groceries', parentId: 'food' },
  { id: 'dining', parentId: 'food' },
  { id: 'transport', parentId: null },
  { id: 'salary', parentId: null },
]

function total(
  month: CategoryTotal['month'],
  categoryId: string,
  kind: CategoryTotal['kind'],
  taka: number,
): CategoryTotal {
  return { month, categoryId, kind, totalBase: tk(taka) }
}

describe('flowOf / monthFlow', () => {
  it('computes savings and the savings rate in basis points', () => {
    expect(flowOf(tk(40_000), tk(27_600))).toEqual({
      income: tk(40_000),
      spending: tk(27_600),
      savings: tk(12_400),
      savingsRateBp: 3100,
    })
  })

  it('has no savings rate without income and goes negative on overspend', () => {
    expect(flowOf(0n, tk(100)).savingsRateBp).toBeNull()
    expect(flowOf(tk(100), tk(150))).toMatchObject({ savings: tk(-50), savingsRateBp: -5000 })
  })

  it('sums one month only', () => {
    const totals = [
      total('2026-11', 'salary', 'income', 50_000),
      total('2026-11', 'food', 'expense', 1_000),
      total('2026-11', 'transport', 'expense', 500),
      total('2026-10', 'food', 'expense', 9_999),
    ]
    expect(monthFlow(totals, '2026-11')).toMatchObject({
      income: tk(50_000),
      spending: tk(1_500),
    })
  })
})

describe('rollUpDays / comparisonTotals', () => {
  const days = [
    {
      day: '2026-10-01' as const,
      categoryId: 'food',
      kind: 'expense' as const,
      totalBase: tk(100),
    },
    { day: '2026-10-03' as const, categoryId: 'food', kind: 'expense' as const, totalBase: tk(50) },
    {
      day: '2026-10-03' as const,
      categoryId: 'salary',
      kind: 'income' as const,
      totalBase: tk(1_000),
    },
    {
      day: '2026-10-04' as const,
      categoryId: 'food',
      kind: 'expense' as const,
      totalBase: tk(999),
    },
  ]

  it('sums the inclusive day range per category, labelled with its month', () => {
    expect(rollUpDays(days, '2026-10-01', '2026-10-03')).toEqual([
      { month: '2026-10', categoryId: 'food', kind: 'expense', totalBase: tk(150) },
      { month: '2026-10', categoryId: 'salary', kind: 'income', totalBase: tk(1_000) },
    ])
  })

  it('uses the same days while in progress and the whole month otherwise', () => {
    const totals = [
      total('2026-10', 'food', 'expense', 5_000),
      total('2026-11', 'food', 'expense', 1),
    ]
    const partial = comparisonTotals(comparisonWindow('2026-11', '2026-11-03'), totals, days)
    expect(monthFlow(partial, '2026-10').spending).toBe(tk(150))
    const full = comparisonTotals(comparisonWindow('2026-11', '2026-12-01'), totals, days)
    expect(full).toEqual([totals[0]])
  })
})

describe('percentChange', () => {
  it('returns one decimal and null from zero', () => {
    expect(percentChange(tk(120), tk(100))).toBe(20)
    expect(percentChange(tk(50), tk(150))).toBe(-66.6)
    expect(percentChange(tk(50), 0n)).toBeNull()
  })
})

describe('comparisonWindow', () => {
  it('compares a finished month with the whole previous month', () => {
    expect(comparisonWindow('2026-10', '2026-11-03')).toEqual({
      partial: false,
      previousMonth: '2026-09',
    })
  })

  it('compares the current month with the same days of the previous month', () => {
    expect(comparisonWindow('2026-11', '2026-11-03')).toEqual({
      partial: true,
      previousMonth: '2026-10',
      day: 3,
      daysInMonth: 30,
      previousFrom: '2026-10-01',
      previousTo: '2026-10-03',
    })
  })

  it('clamps to a shorter previous month', () => {
    const window = comparisonWindow('2026-03', '2026-03-31')
    expect(window.partial && window.previousTo).toBe('2026-02-28')
  })
})

describe('categoryBreakdown', () => {
  const totals = [
    total('2026-11', 'groceries', 'expense', 3_000),
    total('2026-11', 'dining', 'expense', 1_000),
    total('2026-11', 'food', 'expense', 1_000),
    total('2026-11', 'transport', 'expense', 2_500),
    total('2026-11', 'salary', 'income', 40_000),
    total('2026-10', 'groceries', 'expense', 2_000),
    total('2026-10', 'transport', 'expense', 3_000),
    total('2026-10', 'gone', 'expense', 700),
  ]

  it('rolls subcategories into their parent, largest first, with shares', () => {
    const result = categoryBreakdown({
      totals,
      month: '2026-11',
      previous: totals.filter((t) => t.month === '2026-10'),
      categories,
      kind: 'expense',
    })
    expect(result.total).toBe(tk(7_500))
    expect(result.previousTotal).toBe(tk(5_700))
    expect(result.rows.map((r) => [r.categoryId, r.amount, r.previous, r.shareBp])).toEqual([
      ['food', tk(5_000), tk(2_000), 6666],
      ['transport', tk(2_500), tk(3_000), 3333],
    ])
    expect(result.rows[0]?.children.map((c) => [c.categoryId, c.own, c.shareBp])).toEqual([
      ['groceries', false, 6000],
      ['dining', false, 2000],
      ['food', true, 2000],
    ])
    expect(result.rows[1]?.children).toEqual([])
  })

  it('keeps categories it does not know as top level', () => {
    const result = categoryBreakdown({
      totals: [total('2026-11', 'mystery', 'expense', 10)],
      month: '2026-11',
      previous: [],
      categories,
      kind: 'expense',
    })
    expect(result.rows[0]?.categoryId).toBe('mystery')
  })

  it('reads income separately', () => {
    const result = categoryBreakdown({
      totals,
      month: '2026-11',
      previous: [],
      categories,
      kind: 'income',
    })
    expect(result.rows.map((r) => r.categoryId)).toEqual(['salary'])
    expect(result.rows[0]?.shareBp).toBe(10_000)
  })
})

describe('donutSlices', () => {
  const rows = ['a', 'b', 'c', 'd'].map((id, i) => ({
    categoryId: id,
    amount: tk(40 - i * 10),
    previous: 0n,
    shareBp: 4000 - i * 1000,
    children: [],
  }))

  it('keeps every row when they fit', () => {
    expect(donutSlices(rows, 4)).toHaveLength(4)
  })

  it('groups the rest into Other', () => {
    const slices = donutSlices(rows, 3)
    expect(slices.map((s) => [s.categoryId, s.amount, s.shareBp])).toEqual([
      ['a', tk(40), 4000],
      ['b', tk(30), 3000],
      [null, tk(30), 3000],
    ])
  })
})

describe('cashFlowSeries', () => {
  const totals = [
    total('2026-09', 'salary', 'income', 30_000),
    total('2026-09', 'food', 'expense', 35_000),
    total('2026-11', 'salary', 'income', 40_000),
    total('2026-11', 'food', 'expense', 10_000),
  ]

  it('trims months before the first activity and summarizes', () => {
    const series = cashFlowSeries(totals, '2026-11', 6)
    expect(series.points.map((p) => [p.month, p.net])).toEqual([
      ['2026-09', tk(-5_000)],
      ['2026-10', 0n],
      ['2026-11', tk(30_000)],
    ])
    expect(series.averageNet).toBe(tk(25_000) / 3n)
    expect(series.savedMonths).toBe(1)
    expect(series.max).toBe(tk(40_000))
  })

  it('always shows the end month', () => {
    const series = cashFlowSeries([], '2026-11', 6)
    expect(series.points).toEqual([{ month: '2026-11', income: 0n, spending: 0n, net: 0n }])
    expect(series.averageNet).toBe(0n)
  })
})

describe('largestTransactions', () => {
  it('sorts by amount, newest first on ties', () => {
    const rows = [
      { day: '2026-11-01' as const, amount: tk(10) },
      { day: '2026-11-02' as const, amount: tk(50) },
      { day: '2026-11-03' as const, amount: tk(10) },
    ]
    expect(largestTransactions(rows, 2)).toEqual([rows[1], rows[2]])
  })
})

describe('ruleInsight', () => {
  const base: InsightInput = {
    month: '2026-11',
    partial: null,
    flow: flowOf(tk(40_000), tk(20_000)),
    previous: flowOf(tk(40_000), tk(20_000)),
    previousMonth: '2026-10',
    categories: [],
    budgets: [],
    transactions: [],
  }

  it('says when nothing is logged', () => {
    expect(ruleInsight({ ...base, flow: flowOf(0n, 0n) })).toBe('Nothing was logged in November.')
    expect(
      ruleInsight({ ...base, flow: flowOf(0n, 0n), partial: { day: 3, daysInMonth: 30 } }),
    ).toContain('yet')
  })

  it('leads with an overall overspend', () => {
    const text = ruleInsight({
      ...base,
      budgets: [{ name: 'Overall', overall: true, limit: tk(15_000), spent: tk(20_000) }],
    })
    expect(text).toBe("You're ৳5,000 over your ৳15,000 budget this month.")
  })

  it('warns when spending passes income', () => {
    expect(ruleInsight({ ...base, flow: flowOf(tk(10_000), tk(12_000)) })).toBe(
      "You've spent ৳2,000 more than you earned in November.",
    )
  })

  it('names the biggest category mover', () => {
    const text = ruleInsight({
      ...base,
      partial: { day: 3, daysInMonth: 30 },
      categories: [
        { name: 'Food', kind: 'expense', amount: tk(6_000), previous: tk(4_000) },
        { name: 'Transport', kind: 'expense', amount: tk(1_000), previous: tk(900) },
      ],
    })
    expect(text).toBe('Food is up ৳2,000 (50%) vs the same days of October, your biggest change.')
  })

  it('ignores small moves and falls back to the savings rate change', () => {
    const text = ruleInsight({
      ...base,
      flow: flowOf(tk(40_000), tk(10_000)),
      categories: [{ name: 'Food', kind: 'expense', amount: tk(1_100), previous: tk(1_000) }],
    })
    expect(text).toBe("You've saved 75% of your income, up from 50% in October.")
  })

  it('falls back to the top category share without history', () => {
    const text = ruleInsight({
      ...base,
      previous: null,
      categories: [{ name: 'Food', kind: 'expense', amount: tk(5_000), previous: 0n }],
    })
    expect(text).toBe('Food took 25% of your spending in November.')
  })
})

describe('buildInsightInput', () => {
  it('describes the month with names, budgets and the largest rows', () => {
    const input = buildInsightInput({
      month: '2026-11',
      today: '2026-11-03',
      totals: [
        total('2026-11', 'groceries', 'expense', 3_000),
        total('2026-11', 'salary', 'income', 40_000),
        total('2026-10', 'groceries', 'expense', 9_000),
      ],
      days: [{ day: '2026-10-02', categoryId: 'groceries', kind: 'expense', totalBase: tk(1_000) }],
      categories: categories.map((c) => ({ ...c, name: c.id.toUpperCase() })),
      budgets: [
        { categoryId: null, limit: tk(20_000) },
        { categoryId: 'food', limit: tk(2_000) },
      ],
      transactions: [
        { day: '2026-11-01', kind: 'expense', categoryId: 'groceries', note: null, amount: tk(10) },
        { day: '2026-11-02', kind: 'expense', categoryId: null, note: 'Taxi', amount: tk(90) },
      ],
    })
    expect(input.partial).toEqual({ day: 3, daysInMonth: 30 })
    expect(input.previous?.spending).toBe(tk(1_000))
    expect(input.categories[0]).toEqual({
      name: 'FOOD',
      kind: 'expense',
      amount: tk(3_000),
      previous: tk(1_000),
      subcategories: [{ name: 'GROCERIES', amount: tk(3_000) }],
    })
    expect(input.budgets).toEqual([
      { name: 'Overall', overall: true, limit: tk(20_000), spent: tk(3_000) },
      { name: 'FOOD', overall: false, limit: tk(2_000), spent: tk(3_000) },
    ])
    expect(input.transactions.map((t) => [t.category, t.note])).toEqual([
      ['Other', 'Taxi'],
      ['GROCERIES', ''],
    ])
  })
})

describe('insightPrompt', () => {
  it('sends amounts as whole taka and marks a month in progress', () => {
    const { system, user } = insightPrompt({
      month: '2026-11',
      partial: { day: 3, daysInMonth: 30 },
      flow: flowOf(tk(40_000), tk(1_234)),
      previous: null,
      previousMonth: '2026-10',
      categories: [],
      budgets: [],
      transactions: [
        { day: '2026-11-02', kind: 'expense', category: 'Food', note: 'Lunch', amount: tk(450) },
      ],
    })
    expect(system).toContain('so far')
    const data = JSON.parse(user)
    expect(data.thisPeriod.spending).toBe('৳1,234')
    expect(data.inProgress).toEqual({ dayOfMonth: 3, daysInMonth: 30 })
    expect(data.largestTransactions[0]).toMatchObject({ note: 'Lunch', amount: '৳450' })
  })
})

describe('cleanInsight', () => {
  it('strips markdown and whitespace', () => {
    expect(cleanInsight('  **Food** is up.\n\nNice. ')).toBe('Food is up. Nice.')
    expect(cleanInsight('  ')).toBeNull()
  })

  it('cuts long text at a sentence end', () => {
    const long = `${'A sentence that is fairly long. '.repeat(12)}`
    const cleaned = cleanInsight(long) ?? ''
    expect(cleaned.length).toBeLessThanOrEqual(INSIGHT_MAX_LENGTH)
    expect(cleaned.endsWith('.')).toBe(true)
  })
})

describe('bdt formatting', () => {
  it('formats compact labels in lakh/crore without rounding up', () => {
    expect(formatBdtCompact(tk(950))).toBe('৳950')
    expect(formatBdtCompact(tk(40_560))).toBe('৳40.5k')
    expect(formatBdtCompact(tk(40_000))).toBe('৳40k')
    expect(formatBdtCompact(tk(125_000))).toBe('৳1.2L')
    expect(formatBdtCompact(tk(34_000_000))).toBe('৳3.4Cr')
    expect(formatBdtCompact(tk(-2_000))).toBe('-৳2k')
  })

  it('formats signed whole taka', () => {
    expect(formatSignedBdtWhole(tk(2_300))).toBe('+৳2,300')
    expect(formatSignedBdtWhole(tk(-2_300))).toBe('−৳2,300')
  })
})

describe('cashFlowSeries totals', () => {
  it('computes range totals and savings rate', () => {
    const totals = [
      total('2026-10', 'salary', 'income', 100_000),
      total('2026-10', 'food', 'expense', 60_000),
      total('2026-11', 'salary', 'income', 100_000),
      total('2026-11', 'food', 'expense', 40_000),
    ]
    const series = cashFlowSeries(totals, '2026-11', 2)
    expect(series.totalIncome).toBe(tk(200_000))
    expect(series.totalSpending).toBe(tk(100_000))
    expect(series.totalNet).toBe(tk(100_000))
    expect(series.savingsRateBp).toBe(5000)
  })
})

describe('spendingPulse', () => {
  it('computes daily average, projection, no-spend days and peak day', () => {
    const days = [
      {
        day: '2026-11-01' as const,
        categoryId: 'groceries',
        kind: 'expense' as const,
        totalBase: tk(2_000),
      },
      {
        day: '2026-11-03' as const,
        categoryId: 'transport',
        kind: 'expense' as const,
        totalBase: tk(1_000),
      },
    ]
    const pulse = spendingPulse({
      month: '2026-11',
      today: '2026-11-03',
      flow: flowOf(tk(20_000), tk(3_000)),
      previousFlow: flowOf(tk(20_000), tk(1_500)),
      hasPrevious: true,
      days,
      categories,
      overallBudgetLimit: tk(25_000),
    })
    expect(pulse.elapsedDays).toBe(3)
    expect(pulse.dailyAverage).toBe(tk(1_000))
    expect(pulse.previousDailyAverage).toBe(tk(500))
    expect(pulse.projectedSpending).toBe(tk(30_000))
    expect(pulse.projectedOverBudget).toBe(tk(5_000))
    expect(pulse.noSpendDays).toBe(1)
    expect(pulse.peakDay).toEqual({
      day: '2026-11-01',
      amount: tk(2_000),
      topCategoryId: 'food',
    })
  })
})

describe('dailySpendingGrid', () => {
  it('builds calendar cells with intensity levels and peak weekday', () => {
    const days = [
      {
        day: '2026-11-01' as const,
        categoryId: 'groceries',
        kind: 'expense' as const,
        totalBase: tk(4_000),
      },
      {
        day: '2026-11-02' as const,
        categoryId: 'transport',
        kind: 'expense' as const,
        totalBase: tk(1_000),
      },
    ]
    const grid = dailySpendingGrid({
      month: '2026-11',
      today: '2026-11-03',
      days,
      categories,
    })
    expect(grid.leadingBlanks).toBe(0) // 2026-11-01 is Sunday
    expect(grid.cells).toHaveLength(30)
    expect(grid.cells[0]).toMatchObject({ dayNumber: 1, level: 4, topCategoryId: 'food' })
    expect(grid.cells[1]).toMatchObject({ dayNumber: 2, level: 1, topCategoryId: 'transport' })
    expect(grid.cells[2]).toMatchObject({ dayNumber: 3, level: 0, isToday: true })
    expect(grid.cells[3]).toMatchObject({ dayNumber: 4, isFuture: true })
    expect(grid.peakWeekday).toEqual({ weekday: 'Sun', average: tk(4_000) })
  })
})

describe('recordedNetWorthSeries', () => {
  it('returns null when empty and builds sorted daily series from snapshots', () => {
    expect(recordedNetWorthSeries([])).toBeNull()

    const series = recordedNetWorthSeries([
      { day: '2026-11-03', totalBase: tk(104_000) },
      { day: '2026-11-01', totalBase: tk(100_000) },
      { day: '2026-11-02', totalBase: tk(105_000) },
    ])
    expect(series).not.toBeNull()
    expect(series?.points).toEqual([
      { day: '2026-11-01', value: tk(100_000), change: null },
      { day: '2026-11-02', value: tk(105_000), change: tk(5_000) },
      { day: '2026-11-03', value: tk(104_000), change: tk(-1_000) },
    ])
    expect(series?.change).toBe(tk(4_000))
    expect(series?.min).toBe(tk(100_000))
    expect(series?.max).toBe(tk(105_000))
  })
})

describe('enriched insight pipeline', () => {
  it('populates subcategories, pulse, trend, frequentSpending, fees, netWorth, and openLoans', () => {
    const input = buildInsightInput({
      month: '2026-11',
      today: '2026-11-05',
      totals: [
        total('2026-09', 'salary', 'income', 50_000),
        total('2026-09', 'groceries', 'expense', 20_000),
        total('2026-10', 'salary', 'income', 50_000),
        total('2026-10', 'groceries', 'expense', 25_000),
        total('2026-11', 'salary', 'income', 60_000),
        total('2026-11', 'groceries', 'expense', 4_000),
        total('2026-11', 'eating', 'expense', 2_000),
        total('2026-11', 'transport', 'expense', 1_500),
      ],
      days: [{ day: '2026-10-01', categoryId: 'groceries', kind: 'expense', totalBase: tk(2_000) }],
      monthDays: [
        { day: '2026-11-01', categoryId: 'groceries', kind: 'expense', totalBase: tk(3_000) },
        { day: '2026-11-02', categoryId: 'eating', kind: 'expense', totalBase: tk(2_000) },
        { day: '2026-11-04', categoryId: 'transport', kind: 'expense', totalBase: tk(1_500) },
      ],
      categories: [
        ...categories.map((c) => ({ ...c, name: c.id })),
        { id: 'eating', parentId: 'food', name: 'eating' },
      ],
      budgets: [{ categoryId: 'food', limit: tk(5_000) }],
      transactions: [
        {
          day: '2026-11-01',
          kind: 'expense',
          categoryId: 'eating',
          note: 'Coffee',
          amount: tk(300),
        },
        {
          day: '2026-11-02',
          kind: 'expense',
          categoryId: 'eating',
          note: 'coffee ',
          amount: tk(350),
        },
        {
          day: '2026-11-03',
          kind: 'expense',
          categoryId: 'transport',
          note: 'bKash fee',
          amount: tk(50),
          isFee: true,
        },
      ],
      netWorthSnapshots: [
        { day: '2026-11-01', totalBase: tk(100_000) },
        { day: '2026-11-05', totalBase: tk(110_000) },
      ],
      openLoans: { lentRemaining: tk(5_000), borrowedRemaining: 0n, overdueCount: 1 },
    })

    const food = input.categories.find((c) => c.name === 'food')
    expect(food?.subcategories).toEqual([
      { name: 'groceries', amount: tk(4_000) },
      { name: 'eating', amount: tk(2_000) },
    ])
    expect(input.pulse?.dailyAverage).toBe(tk(1_500))
    expect(input.pulse?.peakDay).toEqual({
      day: '2026-11-01',
      amount: tk(3_000),
      category: 'food',
    })
    expect(input.trend).toMatchObject({
      monthsCount: 2,
      averageIncome: tk(50_000),
      averageSpending: tk(22_500),
      savedMonths: 2,
    })
    expect(input.frequentSpending).toEqual([
      { note: 'Coffee', category: 'eating', count: 2, total: tk(650), average: tk(325) },
    ])
    expect(input.fees).toEqual({ total: tk(50), count: 1 })
    expect(input.netWorth).toMatchObject({
      start: tk(100_000),
      end: tk(110_000),
      change: tk(10_000),
      days: 2,
    })
    expect(input.openLoans).toEqual({
      lentRemaining: tk(5_000),
      borrowedRemaining: 0n,
      overdueCount: 1,
    })

    const { user } = insightPrompt(input)
    const parsed = JSON.parse(user)
    expect(parsed.recentMonthsBaseline).toBeDefined()
    expect(parsed.spendingPace).toBeDefined()
    expect(parsed.unbudgetedTopCategories).toEqual([{ name: 'transport', amount: '৳1,500' }])
    expect(parsed.frequentSpending).toHaveLength(1)
    expect(parsed.fees).toEqual({ total: '৳50', count: 1 })
    expect(parsed.netWorth).toMatchObject({ change: '৳10,000', days: 2 })
    expect(parsed.openLoans).toMatchObject({ lentRemaining: '৳5,000', overdueCount: 1 })
  })

  it('omits empty optional sections in insightPrompt and strips think tags in cleanInsight', () => {
    const { user } = insightPrompt({
      month: '2026-11',
      partial: null,
      flow: flowOf(tk(10_000), tk(5_000)),
      previous: null,
      previousMonth: '2026-10',
      categories: [],
      budgets: [],
      transactions: [],
    })
    const parsed = JSON.parse(user)
    expect(parsed.recentMonthsBaseline).toBeUndefined()
    expect(parsed.spendingPace).toBeUndefined()
    expect(parsed.frequentSpending).toBeUndefined()
    expect(parsed.fees).toBeUndefined()
    expect(parsed.netWorth).toBeUndefined()
    expect(parsed.openLoans).toBeUndefined()

    expect(
      cleanInsight('<think>internal reasoning</think>  Food is up **15%** this month.  '),
    ).toBe('Food is up 15% this month.')
    const long = `${'A sentence that is fairly long. '.repeat(15)}`
    expect((cleanInsight(long) ?? '').length).toBeLessThanOrEqual(INSIGHT_MAX_LENGTH)
  })
})

describe('dailySpendColor', () => {
  it('returns null for zero or future days', () => {
    expect(dailySpendColor({ amount: 0n, dailyBudget: tk(1_000), maxAmount: tk(2_000) })).toEqual({
      color: null,
      isOverBudget: false,
      strongFill: false,
    })
    expect(
      dailySpendColor({
        amount: tk(500),
        dailyBudget: tk(1_000),
        maxAmount: tk(2_000),
        isFuture: true,
      }),
    ).toEqual({ color: null, isOverBudget: false, strongFill: false })
  })

  it('uses translucent green range for under/at budget and never red without a budget', () => {
    const low = dailySpendColor({ amount: tk(100), dailyBudget: tk(1_000), maxAmount: tk(2_000) })
    const atBudget = dailySpendColor({
      amount: tk(1_000),
      dailyBudget: tk(1_000),
      maxAmount: tk(2_000),
    })
    const noBudgetMax = dailySpendColor({
      amount: tk(2_000),
      dailyBudget: null,
      maxAmount: tk(2_000),
    })

    expect(low).toEqual({
      color: 'hsla(153, 65%, 53%, 0.27)',
      isOverBudget: false,
      strongFill: false,
    })
    expect(atBudget).toEqual({
      color: 'hsla(146, 78%, 48%, 0.85)',
      isOverBudget: false,
      strongFill: false,
    })
    expect(noBudgetMax).toEqual({
      color: 'hsla(146, 78%, 48%, 0.85)',
      isOverBudget: false,
      strongFill: false,
    })
  })

  it('scales over-budget days into pure red with transparency and full opaque red at maxAmount', () => {
    const slightlyOver = dailySpendColor({
      amount: tk(1_100),
      dailyBudget: tk(1_000),
      maxAmount: tk(2_000),
    })
    const maxSpend = dailySpendColor({
      amount: tk(2_000),
      dailyBudget: tk(1_000),
      maxAmount: tk(2_000),
    })

    expect(slightlyOver).toEqual({
      color: 'hsla(4, 79%, 53%, 0.48)',
      isOverBudget: true,
      strongFill: false,
    })
    expect(maxSpend).toEqual({
      color: 'hsla(0, 88%, 44%, 1)',
      isOverBudget: true,
      strongFill: true,
    })
  })
})
