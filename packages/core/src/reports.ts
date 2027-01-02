/**
 * Reports (F23-F26): monthly summary, category breakdown, cash flow and the summary insight.
 * Every amount is BDT poisha (bigint, T1), read from the daily/monthly aggregates
 * (system-design 4.8). Shares and percentages are numbers for display only, never money.
 */
import { formatBdtWhole } from './bdt'
import { indexSpending, spentFor, type BudgetCategoryRef } from './budgets'
import {
  daysInMonth,
  formatMonthName,
  formatWeekdayShort,
  monthOfDate,
  shiftMonth,
  type DayKey,
  type Month,
} from './month'

/** Spending (expense + fee rows) or income. */
export type ReportKind = 'expense' | 'income'

/** One month's total of one category and kind, unsigned (fees folded into `expense`). */
export type CategoryTotal = {
  month: Month
  categoryId: string
  kind: ReportKind
  totalBase: bigint
}

/** One Dhaka day's total of one category and kind, unsigned (fees folded into `expense`). */
export type DayTotal = { day: DayKey; categoryId: string; kind: ReportKind; totalBase: bigint }

// ---------------------------------------------------------------------------
// Monthly summary (F23)
// ---------------------------------------------------------------------------

export type MonthFlow = {
  income: bigint
  spending: bigint
  /** `income − spending`; negative when more went out than came in. */
  savings: bigint
  /** Savings as basis points of income (3100 = 31%); null without income. Display only. */
  savingsRateBp: number | null
}

export function flowOf(income: bigint, spending: bigint): MonthFlow {
  const savings = income - spending
  return {
    income,
    spending,
    savings,
    savingsRateBp: income > 0n ? Number((savings * 10_000n) / income) : null,
  }
}

/** Income, spending and savings of one month from the monthly totals. */
export function monthFlow(totals: readonly CategoryTotal[], month: Month): MonthFlow {
  let income = 0n
  let spending = 0n
  for (const t of totals) {
    if (t.month !== month) continue
    if (t.kind === 'income') income += t.totalBase
    else spending += t.totalBase
  }
  return flowOf(income, spending)
}

/**
 * The days `from` through `to` summed per category and kind, labelled as `from`'s month, so a
 * part of a month can stand in for a whole one (same-period comparison).
 */
export function rollUpDays(days: readonly DayTotal[], from: DayKey, to: DayKey): CategoryTotal[] {
  const month = monthOfDate(from)
  const sums = new Map<string, CategoryTotal>()
  for (const d of days) {
    if (d.day < from || d.day > to) continue
    const key = `${d.categoryId}|${d.kind}`
    const current = sums.get(key)
    if (current) current.totalBase += d.totalBase
    else sums.set(key, { month, categoryId: d.categoryId, kind: d.kind, totalBase: d.totalBase })
  }
  return [...sums.values()]
}

/** Change from `previous` to `current` in percent, one decimal; null when previous is zero. */
export function percentChange(current: bigint, previous: bigint): number | null {
  if (previous === 0n) return null
  const sign = previous < 0n ? -1n : 1n
  return Number(((current - previous) * 1000n * sign) / previous) / 10
}

/** Share of `part` in `whole` as basis points (0-10000). Display only. */
export function shareBp(part: bigint, whole: bigint): number {
  return whole > 0n ? Number((part * 10_000n) / whole) : 0
}

/**
 * What a month is compared against. A finished month compares with the whole previous month;
 * the current month compares month-to-date with the same days of the previous month, so a
 * month in progress is never measured against a complete one.
 */
export type ComparisonWindow =
  | { partial: false; previousMonth: Month }
  | {
      partial: true
      previousMonth: Month
      /** Today's day of the month (1-based). */
      day: number
      daysInMonth: number
      /** Same days of the previous month (clamped to its length), inclusive. */
      previousFrom: DayKey
      previousTo: DayKey
    }

export function comparisonWindow(month: Month, today: DayKey): ComparisonWindow {
  const previousMonth = shiftMonth(month, -1)
  if (monthOfDate(today) !== month) return { partial: false, previousMonth }
  const day = Number(today.slice(8, 10))
  const lastDay = Math.min(day, daysInMonth(previousMonth))
  return {
    partial: true,
    previousMonth,
    day,
    daysInMonth: daysInMonth(month),
    previousFrom: `${previousMonth}-01`,
    previousTo: `${previousMonth}-${String(lastDay).padStart(2, '0')}`,
  }
}

/**
 * The comparison period's totals, labelled as the previous month: the whole previous month, or
 * its same days (from the daily totals) while the month is in progress.
 */
export function comparisonTotals(
  window: ComparisonWindow,
  totals: readonly CategoryTotal[],
  days: readonly DayTotal[],
): CategoryTotal[] {
  return window.partial
    ? rollUpDays(days, window.previousFrom, window.previousTo)
    : totals.filter((t) => t.month === window.previousMonth)
}

// ---------------------------------------------------------------------------
// Category breakdown (F24)
// ---------------------------------------------------------------------------

export type BreakdownChild = {
  categoryId: string
  /** The parent's own rows (not in any subcategory). */
  own: boolean
  amount: bigint
  previous: bigint
  /** Share of the parent's amount, basis points. */
  shareBp: number
}

export type BreakdownRow = {
  /** Top-level category (subcategories are counted inside it). */
  categoryId: string
  amount: bigint
  previous: bigint
  /** Share of the kind's month total, basis points. */
  shareBp: number
  /** Subcategories with activity this month, largest first. Empty for a plain category. */
  children: BreakdownChild[]
}

export type CategoryBreakdown = { total: bigint; previousTotal: bigint; rows: BreakdownRow[] }

function sumByCategory(totals: readonly CategoryTotal[], month: Month | null, kind: ReportKind) {
  const sums = new Map<string, bigint>()
  for (const t of totals) {
    if ((month !== null && t.month !== month) || t.kind !== kind) continue
    sums.set(t.categoryId, (sums.get(t.categoryId) ?? 0n) + t.totalBase)
  }
  return sums
}

const byAmountDesc = (a: { amount: bigint }, b: { amount: bigint }) =>
  a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1

/**
 * One month's spending or income per top-level category, largest first, with subcategories
 * inside their parent (4.5) and the change from the comparison period (`previous`, e.g. from
 * `comparisonTotals`). Categories missing from `categories` are treated as top level so no
 * amount is lost.
 */
export function categoryBreakdown({
  totals,
  month,
  previous: previousTotals,
  categories,
  kind,
}: {
  totals: readonly CategoryTotal[]
  month: Month
  /** The comparison period's totals only. */
  previous: readonly CategoryTotal[]
  categories: readonly BudgetCategoryRef[]
  kind: ReportKind
}): CategoryBreakdown {
  const parentOf = new Map(categories.map((c) => [c.id, c.parentId]))
  const current = sumByCategory(totals, month, kind)
  const previous = sumByCategory(previousTotals, null, kind)
  const topOf = (id: string) => parentOf.get(id) ?? id

  type Group = { amount: bigint; previous: bigint; parts: Map<string, BreakdownChild> }
  const groups = new Map<string, Group>()
  const groupFor = (top: string) => {
    let group = groups.get(top)
    if (!group) {
      group = { amount: 0n, previous: 0n, parts: new Map() }
      groups.set(top, group)
    }
    return group
  }
  const partFor = (group: Group, id: string, top: string) => {
    let part = group.parts.get(id)
    if (!part) {
      part = { categoryId: id, own: id === top, amount: 0n, previous: 0n, shareBp: 0 }
      group.parts.set(id, part)
    }
    return part
  }

  for (const [id, amount] of current) {
    const top = topOf(id)
    const group = groupFor(top)
    group.amount += amount
    partFor(group, id, top).amount += amount
  }
  for (const [id, amount] of previous) {
    const top = topOf(id)
    const group = groups.get(top)
    if (!group) continue // Nothing this month: not listed.
    group.previous += amount
    const part = group.parts.get(id)
    if (part) part.previous += amount
  }

  let total = 0n
  for (const amount of current.values()) total += amount
  let previousTotal = 0n
  for (const amount of previous.values()) previousTotal += amount

  const rows: BreakdownRow[] = []
  for (const [categoryId, group] of groups) {
    if (group.amount <= 0n) continue
    const parts = [...group.parts.values()].filter((p) => p.amount > 0n)
    // A category with only its own rows has no breakdown to expand.
    const children = parts.some((p) => !p.own)
      ? parts
          .map((p) => ({ ...p, shareBp: shareBp(p.amount, group.amount) }))
          // The parent's own rows go after subcategories of the same size.
          .sort((a, b) => byAmountDesc(a, b) || Number(a.own) - Number(b.own))
      : []
    rows.push({
      categoryId,
      amount: group.amount,
      previous: group.previous,
      shareBp: shareBp(group.amount, total),
      children,
    })
  }
  rows.sort(byAmountDesc)
  return { total, previousTotal, rows }
}

export type DonutSlice = {
  /** Category id, or null for the grouped "Other" slice. */
  categoryId: string | null
  amount: bigint
  shareBp: number
}

/** The largest `max − 1` rows plus one "Other" slice for the rest (all rows if they fit). */
export function donutSlices(rows: readonly BreakdownRow[], max: number): DonutSlice[] {
  if (rows.length <= max) {
    return rows.map((r) => ({ categoryId: r.categoryId, amount: r.amount, shareBp: r.shareBp }))
  }
  const head = rows.slice(0, Math.max(0, max - 1))
  const rest = rows.slice(head.length)
  const restAmount = rest.reduce((sum, r) => sum + r.amount, 0n)
  const restShare = rest.reduce((sum, r) => sum + r.shareBp, 0)
  return [
    ...head.map((r) => ({ categoryId: r.categoryId, amount: r.amount, shareBp: r.shareBp })),
    { categoryId: null, amount: restAmount, shareBp: restShare },
  ]
}

// ---------------------------------------------------------------------------
// Cash flow (F26)
// ---------------------------------------------------------------------------

export type CashFlowPoint = { month: Month; income: bigint; spending: bigint; net: bigint }

export type CashFlowSeries = {
  points: CashFlowPoint[]
  /** Average net per shown month, rounded toward zero. */
  averageNet: bigint
  /** Months with a positive net. */
  savedMonths: number
  /** Largest income or spending of any shown month (chart scale). */
  max: bigint
  totalIncome: bigint
  totalSpending: bigint
  totalNet: bigint
  savingsRateBp: number | null
}

/**
 * Income and spending of the `count` months ending at `endMonth`. Leading months without any
 * activity are left out (before the user started), but the end month is always shown.
 */
export function cashFlowSeries(
  totals: readonly CategoryTotal[],
  endMonth: Month,
  count: number,
): CashFlowSeries {
  const all = Array.from({ length: count }, (_, i) => {
    const month = shiftMonth(endMonth, i - count + 1)
    const flow = monthFlow(totals, month)
    return { month, income: flow.income, spending: flow.spending, net: flow.savings }
  })
  const first = all.findIndex((p) => p.income !== 0n || p.spending !== 0n)
  const points = first === -1 ? all.slice(-1) : all.slice(first)
  const totalIncome = points.reduce((sum, p) => sum + p.income, 0n)
  const totalSpending = points.reduce((sum, p) => sum + p.spending, 0n)
  const totalNet = totalIncome - totalSpending
  const rangeFlow = flowOf(totalIncome, totalSpending)
  return {
    points,
    averageNet: totalNet / BigInt(points.length),
    savedMonths: points.filter((p) => p.net > 0n).length,
    max: points.reduce((m, p) => {
      const top = p.income > p.spending ? p.income : p.spending
      return top > m ? top : m
    }, 0n),
    totalIncome,
    totalSpending,
    totalNet,
    savingsRateBp: rangeFlow.savingsRateBp,
  }
}

// ---------------------------------------------------------------------------
// Spending pulse, daily heatmap & category movers
// ---------------------------------------------------------------------------

export type SpendingPulse = {
  elapsedDays: number
  dailyAverage: bigint
  previousDailyAverage: bigint | null
  projectedSpending: bigint | null
  projectedOverBudget: bigint | null
  noSpendDays: number
  peakDay: { day: DayKey; amount: bigint; topCategoryId: string | null } | null
}

function dayExpenseTotals(
  month: Month,
  days: readonly DayTotal[],
  categories: readonly BudgetCategoryRef[],
) {
  const parentOf = new Map(categories.map((c) => [c.id, c.parentId]))
  const topOf = (id: string) => parentOf.get(id) ?? id
  const byDay = new Map<DayKey, { amount: bigint; byTop: Map<string, bigint> }>()
  for (const d of days) {
    if (monthOfDate(d.day) !== month || d.kind !== 'expense' || d.totalBase <= 0n) continue
    let entry = byDay.get(d.day)
    if (!entry) {
      entry = { amount: 0n, byTop: new Map() }
      byDay.set(d.day, entry)
    }
    entry.amount += d.totalBase
    const top = topOf(d.categoryId)
    entry.byTop.set(top, (entry.byTop.get(top) ?? 0n) + d.totalBase)
  }
  return byDay
}

function topCategoryOfDay(byTop: Map<string, bigint>): string | null {
  let bestId: string | null = null
  let bestAmt = 0n
  for (const [id, amt] of byTop) {
    if (amt > bestAmt) {
      bestAmt = amt
      bestId = id
    }
  }
  return bestId
}

/** Daily pace, month-end projection, no-spend days and peak day for a month. */
export function spendingPulse({
  month,
  today,
  flow,
  previousFlow,
  hasPrevious,
  days,
  categories,
  overallBudgetLimit,
}: {
  month: Month
  today: DayKey
  flow: MonthFlow
  previousFlow: MonthFlow
  hasPrevious: boolean
  days: readonly DayTotal[]
  categories: readonly BudgetCategoryRef[]
  overallBudgetLimit: bigint | null
}): SpendingPulse {
  const window = comparisonWindow(month, today)
  const totalDays = daysInMonth(month)
  const elapsedDays = Math.max(1, window.partial ? window.day : totalDays)
  const dailyAverage = flow.spending / BigInt(elapsedDays)

  const prevDays = window.partial
    ? Math.max(1, Math.min(window.day, daysInMonth(window.previousMonth)))
    : Math.max(1, daysInMonth(window.previousMonth))
  const previousDailyAverage = hasPrevious ? previousFlow.spending / BigInt(prevDays) : null

  const projectedSpending =
    window.partial && window.day >= 2 && flow.spending > 0n
      ? (flow.spending * BigInt(window.daysInMonth)) / BigInt(window.day)
      : null

  const projectedOverBudget =
    projectedSpending !== null && overallBudgetLimit !== null && overallBudgetLimit > 0n
      ? projectedSpending - overallBudgetLimit
      : null

  const byDay = dayExpenseTotals(month, days, categories)
  let noSpendDays = 0
  let peakDay: SpendingPulse['peakDay'] = null
  for (let d = 1; d <= elapsedDays; d++) {
    const key = `${month}-${String(d).padStart(2, '0')}` as DayKey
    const entry = byDay.get(key)
    if (!entry || entry.amount === 0n) {
      noSpendDays += 1
      continue
    }
    if (!peakDay || entry.amount > peakDay.amount) {
      peakDay = {
        day: key,
        amount: entry.amount,
        topCategoryId: topCategoryOfDay(entry.byTop),
      }
    }
  }

  return {
    elapsedDays,
    dailyAverage,
    previousDailyAverage,
    projectedSpending,
    projectedOverBudget,
    noSpendDays,
    peakDay,
  }
}

export type DailyGridCell = {
  day: DayKey
  dayNumber: number
  amount: bigint
  topCategoryId: string | null
  isFuture: boolean
  isToday: boolean
  level: 0 | 1 | 2 | 3 | 4
}

export type DailySpendingGrid = {
  leadingBlanks: number
  cells: DailyGridCell[]
  maxAmount: bigint
  peakWeekday: { weekday: string; average: bigint } | null
}

function heatLevel(amount: bigint, maxAmount: bigint): 0 | 1 | 2 | 3 | 4 {
  if (amount <= 0n || maxAmount <= 0n) return 0
  const bp = Number((amount * 10_000n) / maxAmount)
  if (bp <= 2500) return 1
  if (bp <= 5000) return 2
  if (bp <= 7500) return 3
  return 4
}

/** Calendar heatmap cells (F40) and busiest weekday for one month from `daily_totals`. */
export function dailySpendingGrid({
  month,
  today,
  days,
  categories,
}: {
  month: Month
  today: DayKey
  days: readonly DayTotal[]
  categories: readonly BudgetCategoryRef[]
}): DailySpendingGrid {
  const [year = 0, mm = 1] = month.split('-').map(Number)
  const leadingBlanks = new Date(Date.UTC(year, mm - 1, 1)).getUTCDay()
  const totalDays = daysInMonth(month)
  const byDay = dayExpenseTotals(month, days, categories)

  let maxAmount = 0n
  for (const entry of byDay.values()) {
    if (entry.amount > maxAmount) maxAmount = entry.amount
  }

  const weekdaySums = new Map<string, { total: bigint; count: number }>()
  const cells: DailyGridCell[] = []

  for (let d = 1; d <= totalDays; d++) {
    const key = `${month}-${String(d).padStart(2, '0')}` as DayKey
    const entry = byDay.get(key)
    const amount = entry?.amount ?? 0n
    const isFuture = key > today
    cells.push({
      day: key,
      dayNumber: d,
      amount,
      topCategoryId: entry ? topCategoryOfDay(entry.byTop) : null,
      isFuture,
      isToday: key === today,
      level: isFuture ? 0 : heatLevel(amount, maxAmount),
    })

    if (!isFuture) {
      const wd = formatWeekdayShort(key)
      const current = weekdaySums.get(wd) ?? { total: 0n, count: 0 }
      current.total += amount
      current.count += 1
      weekdaySums.set(wd, current)
    }
  }

  let peakWeekday: DailySpendingGrid['peakWeekday'] = null
  for (const [weekday, { total, count }] of weekdaySums) {
    if (count === 0 || total === 0n) continue
    const average = total / BigInt(count)
    if (!peakWeekday || average > peakWeekday.average) {
      peakWeekday = { weekday, average }
    }
  }

  return { leadingBlanks, cells, maxAmount, peakWeekday }
}

export type DailySpendTone = { color: string | null; isOverBudget: boolean; strongFill: boolean }

/**
 * Shared green-to-red color scale for both the spending calendar and daily bar chart.
 * Red is strictly reserved for over-budget days, scaling to maximum opaque red at `maxAmount`.
 */
export function dailySpendColor({
  amount,
  dailyBudget,
  maxAmount,
  isFuture = false,
}: {
  amount: bigint
  dailyBudget: bigint | null
  maxAmount: bigint
  isFuture?: boolean
}): DailySpendTone {
  if (isFuture || amount <= 0n || maxAmount <= 0n) {
    return { color: null, isOverBudget: false, strongFill: false }
  }

  if (dailyBudget !== null && dailyBudget > 0n && amount > dailyBudget) {
    const span = maxAmount > dailyBudget ? maxAmount - dailyBudget : 1n
    const overRatio = Math.max(
      0,
      Math.min(1, Number(((amount - dailyBudget) * 1000n) / span) / 1000),
    )
    const h = Math.round(4 - overRatio * 4)
    const s = Math.round(78 + overRatio * 10)
    const l = Math.round(54 - overRatio * 10)
    const a = Number((0.42 + overRatio * 0.58).toFixed(2))
    return {
      color: `hsla(${h}, ${s}%, ${l}%, ${a})`,
      isOverBudget: true,
      strongFill: overRatio >= 0.4,
    }
  }

  const cap = dailyBudget !== null && dailyBudget > 0n ? dailyBudget : maxAmount
  const r = Math.max(0, Math.min(1, Number((amount * 1000n) / cap) / 1000))
  const h = Math.round(154 - r * 8)
  const s = Math.round(64 + r * 14)
  const l = Math.round(54 - r * 6)
  const a = Number((0.2 + r * 0.65).toFixed(2))
  return { color: `hsla(${h}, ${s}%, ${l}%, ${a})`, isOverBudget: false, strongFill: false }
}

export type NetWorthSnapshot = { day: DayKey; totalBase: bigint }

export type DailyNetWorthPoint = { day: DayKey; value: bigint; change: bigint | null }

export type DailyNetWorthSeries = {
  points: DailyNetWorthPoint[]
  startValue: bigint
  endValue: bigint
  change: bigint
  changePercent: number | null
  min: bigint
  max: bigint
}

/**
 * Builds a chronological daily net worth series strictly from recorded `net_worth_snapshots`.
 * Returns null when no snapshots exist.
 */
export function recordedNetWorthSeries(
  snapshots: readonly NetWorthSnapshot[],
): DailyNetWorthSeries | null {
  if (snapshots.length === 0) return null
  const byDay = new Map<DayKey, bigint>()
  for (const s of snapshots) byDay.set(s.day, s.totalBase)

  const sortedDays = [...byDay.keys()].sort()
  const points: DailyNetWorthPoint[] = sortedDays.map((day, idx) => {
    const value = byDay.get(day)!
    const prevValue = idx > 0 ? byDay.get(sortedDays[idx - 1]!)! : null
    return {
      day,
      value,
      change: prevValue !== null ? value - prevValue : null,
    }
  })

  const startValue = points[0]!.value
  const endValue = points.at(-1)!.value
  const change = endValue - startValue
  let min = startValue
  let max = startValue
  for (const p of points) {
    if (p.value < min) min = p.value
    if (p.value > max) max = p.value
  }

  return {
    points,
    startValue,
    endValue,
    change,
    changePercent: percentChange(endValue, startValue),
    min,
    max,
  }
}

// ---------------------------------------------------------------------------
// Insight (F23): one sentence about the month, from rules or cloud AI
// ---------------------------------------------------------------------------

/** Everything an insight may use. Built once and shared by the rules and the AI prompt. */
export type InsightInput = {
  month: Month
  /** Set while the month is in progress. */
  partial: { day: number; daysInMonth: number } | null
  flow: MonthFlow
  /** The comparison period (same days last month while in progress); null without history. */
  previous: MonthFlow | null
  previousMonth: Month
  /** Top-level categories with activity this month, largest first. */
  categories: {
    name: string
    kind: ReportKind
    amount: bigint
    previous: bigint
    subcategories?: { name: string; amount: bigint }[]
  }[]
  /** This month's budgets; `name` is "Overall" for the overall budget. */
  budgets: { name: string; overall: boolean; limit: bigint; spent: bigint }[]
  /** The month's largest expense and income rows. */
  transactions: { day: DayKey; kind: ReportKind; category: string; note: string; amount: bigint }[]
  /** Daily pace, projection, peak day, and busiest weekday when daily totals are available. */
  pulse?: {
    dailyAverage: bigint
    previousDailyAverage: bigint | null
    projectedSpending: bigint | null
    projectedOverBudget: bigint | null
    noSpendDays: number
    elapsedDays: number
    peakDay: { day: DayKey; amount: bigint; category: string | null } | null
    busiestWeekday: { weekday: string; average: bigint } | null
  }
  /** Multi-month baseline from prior completed months in the recent window. */
  trend?: {
    monthsCount: number
    averageIncome: bigint
    averageSpending: bigint
    averageNet: bigint
    savedMonths: number
  }
  /** Repeated expense notes (2+ occurrences in the month), sorted by total spend. */
  frequentSpending?: {
    note: string
    category: string
    count: number
    total: bigint
    average: bigint
  }[]
  /** Transaction fees (fee legs) paid this month when > 0. */
  fees?: { total: bigint; count: number }
  /** Net worth movement across recorded daily snapshots. */
  netWorth?: {
    start: bigint
    end: bigint
    change: bigint
    changePercent: number | null
    days: number
  }
  /** Aggregated open loans summary (no contact PII). */
  openLoans?: {
    lentRemaining: bigint
    borrowedRemaining: bigint
    overdueCount: number
  }
}

/** The `max` largest rows (by amount), newest first on ties. */
export function largestTransactions<T extends { amount: bigint; day: DayKey }>(
  rows: readonly T[],
  max: number,
): T[] {
  return [...rows]
    .sort((a, b) =>
      a.amount === b.amount ? (a.day < b.day ? 1 : -1) : a.amount > b.amount ? -1 : 1,
    )
    .slice(0, max)
}

/** Insight transactions: the month's largest rows sent to the AI. */
export const INSIGHT_TRANSACTION_COUNT = 20

const FREQUENT_SPENDING_LIMIT = 8

/** Groups repeated non-fee expense notes (2+ times) sorted by total spend descending. */
export function frequentSpendingPatterns(
  transactions: readonly {
    kind: ReportKind
    categoryId: string | null
    note: string | null
    amount: bigint
    isFee?: boolean
  }[],
  categoryNameOf: (id: string | null) => string,
): NonNullable<InsightInput['frequentSpending']> {
  const groups = new Map<
    string,
    { note: string; categoryCounts: Map<string, number>; count: number; total: bigint }
  >()
  for (const t of transactions) {
    if (t.kind !== 'expense' || t.isFee) continue
    const trimmed = t.note?.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    const category = categoryNameOf(t.categoryId)
    let entry = groups.get(key)
    if (!entry) {
      entry = { note: trimmed, categoryCounts: new Map(), count: 0, total: 0n }
      groups.set(key, entry)
    }
    entry.count += 1
    entry.total += t.amount
    entry.categoryCounts.set(category, (entry.categoryCounts.get(category) ?? 0) + 1)
  }

  return [...groups.values()]
    .filter((g) => g.count >= 2)
    .sort((a, b) => (a.total === b.total ? b.count - a.count : a.total > b.total ? -1 : 1))
    .slice(0, FREQUENT_SPENDING_LIMIT)
    .map((g) => {
      let topCategory = 'Other'
      let topCount = -1
      for (const [cat, count] of g.categoryCounts) {
        if (count > topCount) {
          topCount = count
          topCategory = cat
        }
      }
      return {
        note: g.note,
        category: topCategory,
        count: g.count,
        total: g.total,
        average: g.total / BigInt(g.count),
      }
    })
}

/**
 * The insight input from report data. The app (rules, without transactions) and the AI route
 * (with them) both build it here, so they describe the month the same way.
 */
export function buildInsightInput({
  month,
  today,
  totals,
  days,
  monthDays,
  categories,
  budgets,
  transactions = [],
  netWorthSnapshots,
  openLoans,
}: {
  month: Month
  today: DayKey
  /** Monthly totals covering `month` and up to 5 prior months. */
  totals: readonly CategoryTotal[]
  /** Daily totals covering the comparison days (only read while `month` is in progress). */
  days: readonly DayTotal[]
  /** Daily totals for `month` itself (used for spending pulse & busiest weekday). */
  monthDays?: readonly DayTotal[]
  categories: readonly (BudgetCategoryRef & { name: string })[]
  /** This month's budgets: category (null = overall) and effective limit. */
  budgets: readonly { categoryId: string | null; limit: bigint }[]
  transactions?: readonly {
    day: DayKey
    kind: ReportKind
    categoryId: string | null
    note: string | null
    amount: bigint
    isFee?: boolean
  }[]
  netWorthSnapshots?: readonly NetWorthSnapshot[]
  openLoans?: { lentRemaining: bigint; borrowedRemaining: bigint; overdueCount: number } | null
}): InsightInput {
  const window = comparisonWindow(month, today)
  const previousTotals = comparisonTotals(window, totals, days)
  const flow = monthFlow(totals, month)
  const previousFlow = monthFlow(previousTotals, window.previousMonth)
  const hasPrevious = previousFlow.income !== 0n || previousFlow.spending !== 0n
  const names = new Map(categories.map((c) => [c.id, c.name]))
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? 'Other') : 'Other')

  const breakdown = (kind: ReportKind) =>
    categoryBreakdown({ totals, month, previous: previousTotals, categories, kind }).rows.map(
      (r) => {
        const subcategories = r.children
          .filter((c) => !c.own)
          .map((c) => ({ name: nameOf(c.categoryId), amount: c.amount }))
        return {
          name: nameOf(r.categoryId),
          kind,
          amount: r.amount,
          previous: r.previous,
          ...(subcategories.length > 0 ? { subcategories } : {}),
        }
      },
    )

  // Budget actuals count subcategories inside their parent, as Budgets does (4.5).
  const spending = indexSpending(
    [...sumByCategory(totals, month, 'expense')].map(([categoryId, spentBase]) => ({
      categoryId,
      spentBase,
    })),
    categories,
  )

  const overallBudget = budgets.find((b) => b.categoryId === null)
  const pulse =
    monthDays && monthDays.length > 0
      ? (() => {
          const p = spendingPulse({
            month,
            today,
            flow,
            previousFlow,
            hasPrevious,
            days: monthDays,
            categories,
            overallBudgetLimit: overallBudget ? overallBudget.limit : null,
          })
          const grid = dailySpendingGrid({ month, today, days: monthDays, categories })
          return {
            dailyAverage: p.dailyAverage,
            previousDailyAverage: p.previousDailyAverage,
            projectedSpending: p.projectedSpending,
            projectedOverBudget: p.projectedOverBudget,
            noSpendDays: p.noSpendDays,
            elapsedDays: p.elapsedDays,
            peakDay: p.peakDay
              ? {
                  day: p.peakDay.day,
                  amount: p.peakDay.amount,
                  category: p.peakDay.topCategoryId ? nameOf(p.peakDay.topCategoryId) : null,
                }
              : null,
            busiestWeekday: grid.peakWeekday,
          }
        })()
      : undefined

  const priorSeries = cashFlowSeries(totals, shiftMonth(month, -1), 5)
  const activePrior = priorSeries.points.filter((p) => p.income !== 0n || p.spending !== 0n)
  const trend =
    activePrior.length > 0
      ? (() => {
          const count = BigInt(activePrior.length)
          const totalIncome = activePrior.reduce((s, p) => s + p.income, 0n)
          const totalSpending = activePrior.reduce((s, p) => s + p.spending, 0n)
          const totalNet = totalIncome - totalSpending
          return {
            monthsCount: activePrior.length,
            averageIncome: totalIncome / count,
            averageSpending: totalSpending / count,
            averageNet: totalNet / count,
            savedMonths: activePrior.filter((p) => p.net > 0n).length,
          }
        })()
      : undefined

  const frequentSpending = frequentSpendingPatterns(transactions, nameOf)

  let feeTotal = 0n
  let feeCount = 0
  for (const t of transactions) {
    if (!t.isFee) continue
    feeTotal += t.amount
    feeCount += 1
  }
  const fees = feeCount > 0 && feeTotal > 0n ? { total: feeTotal, count: feeCount } : undefined

  const nwSeries =
    netWorthSnapshots && netWorthSnapshots.length >= 2
      ? recordedNetWorthSeries(netWorthSnapshots)
      : null
  const netWorth =
    nwSeries && nwSeries.points.length >= 2
      ? {
          start: nwSeries.startValue,
          end: nwSeries.endValue,
          change: nwSeries.change,
          changePercent: nwSeries.changePercent,
          days: nwSeries.points.length,
        }
      : undefined

  const loansSummary =
    openLoans &&
    (openLoans.lentRemaining > 0n || openLoans.borrowedRemaining > 0n || openLoans.overdueCount > 0)
      ? openLoans
      : undefined

  return {
    month,
    partial: window.partial ? { day: window.day, daysInMonth: window.daysInMonth } : null,
    flow,
    previous: hasPrevious ? previousFlow : null,
    previousMonth: window.previousMonth,
    categories: [...breakdown('expense'), ...breakdown('income')],
    budgets: budgets.map((b) => ({
      name: b.categoryId === null ? 'Overall' : nameOf(b.categoryId),
      overall: b.categoryId === null,
      limit: b.limit,
      spent: spentFor(spending, b.categoryId),
    })),
    transactions: largestTransactions(transactions, INSIGHT_TRANSACTION_COUNT).map((t) => ({
      day: t.day,
      kind: t.kind,
      category: nameOf(t.categoryId),
      note: t.note ?? '',
      amount: t.amount,
    })),
    ...(pulse ? { pulse } : {}),
    ...(trend ? { trend } : {}),
    ...(frequentSpending.length > 0 ? { frequentSpending } : {}),
    ...(fees ? { fees } : {}),
    ...(netWorth ? { netWorth } : {}),
    ...(loansSummary ? { openLoans: loansSummary } : {}),
  }
}

/** A category change worth mentioning: at least 10% and ৳500. */
const MOVER_MIN_BASE = 50_000n
const MOVER_MIN_PERCENT = 10

function percentLabel(value: number) {
  return `${Math.round(Math.abs(value))}%`
}

/** One plain sentence about the month, by priority. Always available, no network. */
export function ruleInsight(input: InsightInput): string {
  const { flow, previous, partial } = input
  const monthName = formatMonthName(input.month)
  const previousName = formatMonthName(input.previousMonth)
  const versus = partial ? `the same days of ${previousName}` : previousName
  const soFar = partial ? ' so far' : ''

  if (flow.income === 0n && flow.spending === 0n) {
    return partial
      ? `Nothing logged in ${monthName} yet. Log an expense to start your report.`
      : `Nothing was logged in ${monthName}.`
  }

  const overall = input.budgets.find((b) => b.overall)
  if (overall && overall.spent > overall.limit) {
    return `You're ${formatBdtWhole(overall.spent - overall.limit)} over your ${formatBdtWhole(overall.limit)} budget${soFar} this month.`
  }

  if (flow.income > 0n && flow.savings < 0n) {
    return `You've spent ${formatBdtWhole(-flow.savings)} more than you earned${soFar} in ${monthName}.`
  }

  if (previous) {
    let mover: { name: string; delta: bigint; percent: number } | null = null
    for (const c of input.categories) {
      if (c.kind !== 'expense' || c.previous === 0n) continue
      const delta = c.amount - c.previous
      const percent = percentChange(c.amount, c.previous) ?? 0
      const size = delta < 0n ? -delta : delta
      if (size < MOVER_MIN_BASE || Math.abs(percent) < MOVER_MIN_PERCENT) continue
      if (!mover || size > (mover.delta < 0n ? -mover.delta : mover.delta)) {
        mover = { name: c.name, delta, percent }
      }
    }
    if (mover) {
      return mover.delta > 0n
        ? `${mover.name} is up ${formatBdtWhole(mover.delta)} (${percentLabel(mover.percent)}) vs ${versus}, your biggest change.`
        : `${mover.name} is down ${formatBdtWhole(-mover.delta)} (${percentLabel(mover.percent)}) vs ${versus}. Nice work.`
    }

    if (flow.savingsRateBp !== null && previous.savingsRateBp !== null) {
      const now = Math.round(flow.savingsRateBp / 100)
      const before = Math.round(previous.savingsRateBp / 100)
      if (now !== before) {
        return `You've saved ${now}% of your income${soFar}, ${now > before ? 'up' : 'down'} from ${before}% in ${versus}.`
      }
    }
  }

  const top = input.categories.find((c) => c.kind === 'expense')
  if (top && flow.spending > 0n) {
    const share = Math.round(shareBp(top.amount, flow.spending) / 100)
    return `${top.name} took ${share}% of your spending${soFar} in ${monthName}.`
  }

  if (flow.savingsRateBp !== null && flow.savings > 0n) {
    return `You've saved ${Math.round(flow.savingsRateBp / 100)}% of your income${soFar} in ${monthName}.`
  }
  return `You've spent ${formatBdtWhole(flow.spending)}${soFar} in ${monthName}.`
}

const taka = (amount: bigint) => formatBdtWhole(amount)

function flowJson(flow: MonthFlow) {
  return {
    income: taka(flow.income),
    spending: taka(flow.spending),
    saved: taka(flow.savings),
    savingsRatePercent: flow.savingsRateBp === null ? null : Math.round(flow.savingsRateBp / 100),
  }
}

/** Upper bound on the insight the AI returns, enforced again after generation. */
export const INSIGHT_MAX_LENGTH = 380

/** System and user text for the cloud AI insight (system-design 9). */
export function insightPrompt(input: InsightInput): { system: string; user: string } {
  const system = [
    'You are Spendy, a personal finance analyst for Bangladesh. All amounts are in taka (৳).',
    `Write 2-3 crisp, insightful sentences about the user's month from the JSON data, under ${INSIGHT_MAX_LENGTH - 20} characters.`,
    'Prioritize: (1) the single most important signal — a budget overrun or projected month-end overrun,',
    'spending exceeding income, or a notable savings/spending shift vs the comparison period and recent months baseline;',
    '(2) the concrete driver from subcategories, frequent spending habits, large transactions, fees, or peak days/weekdays;',
    'and (3) one specific, grounded pace or actionable takeaway (or net worth / overdue loan note if relevant).',
    'Use exact numbers from the data with ৳ and commas, whole taka only. If inProgress is present, frame numbers as "so far".',
    'Be warm and direct. Plain text only: no markdown, no bullet points, no emojis, no greetings, no generic filler, never invent numbers.',
  ].join(' ')

  const budgetNames = new Set(input.budgets.filter((b) => !b.overall).map((b) => b.name))
  const unbudgetedTopCategories = input.categories
    .filter((c) => c.kind === 'expense' && !budgetNames.has(c.name) && c.amount > 0n)
    .slice(0, 3)
    .map((c) => ({ name: c.name, amount: taka(c.amount) }))

  const data: Record<string, unknown> = {
    month: formatMonthName(input.month),
    inProgress: input.partial
      ? { dayOfMonth: input.partial.day, daysInMonth: input.partial.daysInMonth }
      : null,
    thisPeriod: flowJson(input.flow),
    comparison: input.previous
      ? {
          period: input.partial
            ? `${formatMonthName(input.previousMonth)} 1-${input.partial.day}`
            : formatMonthName(input.previousMonth),
          ...flowJson(input.previous),
        }
      : null,
    categories: input.categories.map((c) => {
      const total = c.kind === 'expense' ? input.flow.spending : input.flow.income
      const changePct = c.previous > 0n ? percentChange(c.amount, c.previous) : null
      return {
        name: c.name,
        type: c.kind === 'expense' ? 'spending' : 'income',
        amount: taka(c.amount),
        sharePercent: total > 0n ? Math.round(shareBp(c.amount, total) / 100) : 0,
        comparison: taka(c.previous),
        ...(changePct !== null ? { changePercent: Math.round(changePct) } : {}),
        ...(c.subcategories && c.subcategories.length > 0
          ? {
              subcategories: c.subcategories.map((s) => ({
                name: s.name,
                amount: taka(s.amount),
              })),
            }
          : {}),
      }
    }),
    budgets: input.budgets.map((b) => {
      const over = b.spent > b.limit ? b.spent - b.limit : 0n
      const remaining = b.limit > b.spent ? b.limit - b.spent : 0n
      return {
        name: b.name,
        limit: taka(b.limit),
        spent: taka(b.spent),
        percentUsed: b.limit > 0n ? Math.round(shareBp(b.spent, b.limit) / 100) : 0,
        ...(over > 0n ? { overBy: taka(over) } : { remaining: taka(remaining) }),
      }
    }),
    largestTransactions: input.transactions.map((t) => ({
      date: t.day,
      type: t.kind === 'expense' ? 'spending' : 'income',
      category: t.category,
      note: t.note,
      amount: taka(t.amount),
    })),
  }

  if (input.trend) {
    data.recentMonthsBaseline = {
      monthsCount: input.trend.monthsCount,
      averageIncome: taka(input.trend.averageIncome),
      averageSpending: taka(input.trend.averageSpending),
      averageNet: taka(input.trend.averageNet),
      savedMonths: input.trend.savedMonths,
    }
  }
  if (input.pulse) {
    data.spendingPace = {
      dailyAverage: taka(input.pulse.dailyAverage),
      previousDailyAverage:
        input.pulse.previousDailyAverage !== null ? taka(input.pulse.previousDailyAverage) : null,
      projectedSpending:
        input.pulse.projectedSpending !== null ? taka(input.pulse.projectedSpending) : null,
      projectedOverBudget:
        input.pulse.projectedOverBudget !== null ? taka(input.pulse.projectedOverBudget) : null,
      noSpendDays: input.pulse.noSpendDays,
      elapsedDays: input.pulse.elapsedDays,
      peakDay: input.pulse.peakDay
        ? {
            day: input.pulse.peakDay.day,
            amount: taka(input.pulse.peakDay.amount),
            category: input.pulse.peakDay.category,
          }
        : null,
      busiestWeekday: input.pulse.busiestWeekday
        ? {
            weekday: input.pulse.busiestWeekday.weekday,
            average: taka(input.pulse.busiestWeekday.average),
          }
        : null,
    }
  }
  if (unbudgetedTopCategories.length > 0) {
    data.unbudgetedTopCategories = unbudgetedTopCategories
  }
  if (input.frequentSpending && input.frequentSpending.length > 0) {
    data.frequentSpending = input.frequentSpending.map((f) => ({
      note: f.note,
      category: f.category,
      count: f.count,
      total: taka(f.total),
      average: taka(f.average),
    }))
  }
  if (input.fees) {
    data.fees = {
      total: taka(input.fees.total),
      count: input.fees.count,
    }
  }
  if (input.netWorth) {
    data.netWorth = {
      start: taka(input.netWorth.start),
      end: taka(input.netWorth.end),
      change: taka(input.netWorth.change),
      changePercent:
        input.netWorth.changePercent !== null ? Math.round(input.netWorth.changePercent) : null,
      days: input.netWorth.days,
    }
  }
  if (input.openLoans) {
    data.openLoans = {
      lentRemaining: taka(input.openLoans.lentRemaining),
      borrowedRemaining: taka(input.openLoans.borrowedRemaining),
      overdueCount: input.openLoans.overdueCount,
    }
  }

  return { system, user: JSON.stringify(data) }
}

/** Cleans AI output to one plain line within the length limit; null when nothing is left. */
export function cleanInsight(text: string): string | null {
  const plain = text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/[*_#`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!plain) return null
  if (plain.length <= INSIGHT_MAX_LENGTH) return plain
  const cut = plain.slice(0, INSIGHT_MAX_LENGTH)
  const sentenceEnd = cut.lastIndexOf('. ')
  return sentenceEnd > 40 ? cut.slice(0, sentenceEnd + 1) : `${cut.trimEnd()}…`
}

/** What `POST /api/ai/insight` answers (F23). Anything but `ok` keeps the rule-based text. */
export type InsightResponse =
  | {
      status: 'ok'
      text: string
      generatedAt: string
      /** Written from older numbers; a refresh is due later (rate limit or refresh window). */
      stale: boolean
    }
  /** Cloud AI is off in Settings (T7). */
  | { status: 'disabled' }
  /** Nothing logged this month, so there's nothing to say. */
  | { status: 'empty' }
  /** Daily AI limit reached and no earlier insight to show (T3). */
  | { status: 'limited' }
  /** Not configured, or the AI call failed. */
  | { status: 'unavailable' }
