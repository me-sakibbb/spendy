/**
 * Budgets (F18-F22): budget vs actual, daily safe-to-spend, rollover leftovers and suggestions.
 * Every amount is BDT poisha (bigint, T1). Budget keys are a category id, or null for the
 * overall monthly budget. Mirrors `budget_spent` in SQL (docs/system-design.md 4.5 and 5).
 */
import type { Month } from './month'
import { shiftMonth } from './month'

/** A budget's category, or null for the overall budget. */
export type BudgetKey = string | null

export type BudgetCategoryRef = { id: string; parentId: string | null; archived?: boolean }

/** Spending (expenses + fees, positive) in one category and month. */
export type CategorySpending = { month: Month; categoryId: string; spentBase: bigint }

/** Spending per category with subcategories counted inside their parent too, plus the total. */
export type SpendingIndex = {
  total: bigint
  /** Own spending plus, for a parent, its subcategories' spending. */
  byCategory: ReadonlyMap<string, bigint>
}

/** Spending of one month, indexed for budget lookups (4.5: a parent includes its children). */
export function indexSpending(
  rows: readonly Pick<CategorySpending, 'categoryId' | 'spentBase'>[],
  categories: readonly BudgetCategoryRef[],
): SpendingIndex {
  const parentOf = new Map(categories.map((c) => [c.id, c.parentId]))
  const byCategory = new Map<string, bigint>()
  let total = 0n
  const add = (id: string, amount: bigint) =>
    byCategory.set(id, (byCategory.get(id) ?? 0n) + amount)
  for (const row of rows) {
    total += row.spentBase
    add(row.categoryId, row.spentBase)
    const parentId = parentOf.get(row.categoryId)
    if (parentId) add(parentId, row.spentBase)
  }
  return { total, byCategory }
}

/** Spending counted against a budget key. */
export function spentFor(index: SpendingIndex, key: BudgetKey): bigint {
  return key === null ? index.total : (index.byCategory.get(key) ?? 0n)
}

/** Alert thresholds in percent (F20); each fires once per budget. */
export const BUDGET_ALERT_THRESHOLDS = [80, 100] as const

/** `ok` below 80%, `warning` from 80%, `limit` once spending reaches the limit. */
export type BudgetLevel = 'ok' | 'warning' | 'limit'

export type BudgetProgress = {
  /** Effective limit: amount + accepted rollover. */
  limit: bigint
  spent: bigint
  /** Negative when overspent. */
  remaining: bigint
  /** Spent share of the limit for progress bars, 0-100 (capped). Display only, not money. */
  percent: number
  level: BudgetLevel
}

export function budgetProgress(limit: bigint, spent: bigint): BudgetProgress {
  const remaining = limit - spent
  if (limit <= 0n) {
    return {
      limit,
      spent,
      remaining,
      percent: spent > 0n ? 100 : 0,
      level: spent > 0n ? 'limit' : 'ok',
    }
  }
  const [warning = 80, full = 100] = BUDGET_ALERT_THRESHOLDS
  const level: BudgetLevel =
    spent * 100n >= limit * BigInt(full)
      ? 'limit'
      : spent * 100n >= limit * BigInt(warning)
        ? 'warning'
        : 'ok'
  const permille = (spent * 1000n) / limit
  return { limit, spent, remaining, percent: Math.min(100, Number(permille) / 10), level }
}

/** How far subcategory budgets add up past their parent's (0 when they fit). Warned in the UI. */
export function childBudgetOverflow(parentLimit: bigint, childLimits: readonly bigint[]): bigint {
  const sum = childLimits.reduce((a, b) => a + b, 0n)
  return sum > parentLimit ? sum - parentLimit : 0n
}

/** Floor division for bigint (toward minus infinity), so negative allowances stay conservative. */
function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q
}

export type SafeToSpendInput = {
  /** Monthly limit `B`: overall budget, else the sum of top-level category budgets. */
  limit: bigint
  /** Spending this month before today, `S`. */
  spentBeforeToday: bigint
  /** Spending today, `T`. */
  spentToday: bigint
  /** Days left in the month including today, `D` (at least 1). */
  daysLeft: number
}

export type SafeToSpend = {
  /** `(B − S) / D`: fixed for the day; only today's spending moves `safeToday`. */
  dailyAllowance: bigint
  /** `dailyAllowance − T`; negative is today's overspend. */
  safeToday: bigint
  /** `B − S − T`. */
  remainingMonth: bigint
  /** Tomorrow's allowance if nothing else is spent today; null on the last day. */
  tomorrowAllowance: bigint | null
  /** Spent share of the month's limit, 0-100, for the progress bar. */
  percent: number
}

/** Daily safe-to-spend (F19, system-design 5). Rounded down to the poisha. */
export function safeToSpend({
  limit,
  spentBeforeToday,
  spentToday,
  daysLeft,
}: SafeToSpendInput): SafeToSpend {
  const days = BigInt(Math.max(1, daysLeft))
  const dailyAllowance = floorDiv(limit - spentBeforeToday, days)
  const remainingMonth = limit - spentBeforeToday - spentToday
  return {
    dailyAllowance,
    safeToday: dailyAllowance - spentToday,
    remainingMonth,
    tomorrowAllowance: days > 1n ? floorDiv(remainingMonth, days - 1n) : null,
    percent: budgetProgress(limit, spentBeforeToday + spentToday).percent,
  }
}

export type MonthPaceInput = {
  limit: bigint
  /** Spent this month so far, today included. */
  spent: bigint
  daysInMonth: number
  /** Days left in the month including today (as safe-to-spend uses). */
  daysLeft: number
}

export type MonthPace = {
  /** Even-pace spending by the end of today: `limit × elapsed / days`, rounded down. */
  expected: bigint
  /** `expected − spent`: positive is under pace, negative over. */
  delta: bigint
  /** Share of the month passed by the end of today, 0-100. */
  elapsedPercent: number
}

/** Spending against an even pace through the month (Home pace strip). */
export function monthPace({ limit, spent, daysInMonth, daysLeft }: MonthPaceInput): MonthPace {
  const days = Math.max(1, daysInMonth)
  const elapsed = Math.min(days, Math.max(1, days - daysLeft + 1))
  const expected = floorDiv(limit * BigInt(elapsed), BigInt(days))
  return {
    expected,
    delta: expected - spent,
    elapsedPercent: Math.round((elapsed / days) * 100),
  }
}

/** One budget row as far as limits go. */
export type BudgetLimit = {
  categoryId: BudgetKey
  amountBase: bigint
  rolloverBase: bigint
}

export function budgetLimit(budget: Pick<BudgetLimit, 'amountBase' | 'rolloverBase'>): bigint {
  return budget.amountBase + budget.rolloverBase
}

/**
 * The monthly limit safe-to-spend uses: the overall budget, else the sum of top-level category
 * budgets; null with no budgets.
 */
export function monthlyLimit(
  budgets: readonly BudgetLimit[],
  categories: readonly BudgetCategoryRef[],
): bigint | null {
  const overall = budgets.find((b) => b.categoryId === null)
  if (overall) return budgetLimit(overall)
  const topLevel = new Set(categories.filter((c) => !c.parentId).map((c) => c.id))
  const tops = budgets.filter((b) => b.categoryId !== null && topLevel.has(b.categoryId))
  return tops.length > 0 ? tops.reduce((sum, b) => sum + budgetLimit(b), 0n) : null
}

/** A finished month's result for one budget, offered at month end (F21). Negative = overspent. */
export function rolloverLeftover(budget: BudgetLimit, index: SpendingIndex): bigint {
  return budgetLimit(budget) - spentFor(index, budget.categoryId)
}

/** Budget suggestions look back at most this many complete months (F22). */
export const SUGGESTION_MAX_MONTHS = 6

const TAKA = 100n

/** Rounding step by size: ৳50 below ৳2,000, ৳100 below ৳10,000, else ৳500. */
export function suggestionStep(amount: bigint): bigint {
  if (amount < 2_000n * TAKA) return 50n * TAKA
  if (amount < 10_000n * TAKA) return 100n * TAKA
  return 500n * TAKA
}

/** Rounds to the nearest step (half up), never down to zero. */
export function roundToStep(amount: bigint, step: bigint): bigint {
  const rounded = ((amount + step / 2n) / step) * step
  return rounded > 0n ? rounded : step
}

/** Median of bigints; the mean of the middle two for an even count, rounded half up. */
export function medianOf(values: readonly bigint[]): bigint {
  if (values.length === 0) return 0n
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const mid = Math.floor(sorted.length / 2)
  const upper = sorted[mid] ?? 0n
  if (sorted.length % 2 === 1) return upper
  const lower = sorted[mid - 1] ?? 0n
  return (lower + upper + 1n) / 2n
}

export type BudgetSuggestion = {
  categoryId: BudgetKey
  amountBase: bigint
  /** Complete months the median is based on. */
  months: number
}

/**
 * Suggestions for `month` (F22): the median of the complete months before it, at most 6 and
 * starting from the first month with any spending (so newer users get suggestions from 1 month).
 * Months without spending in a category count as zero. Live top-level categories (with their
 * subcategories) and the overall budget only; a zero median gives no suggestion.
 */
export function suggestBudgets({
  month,
  history,
  categories,
}: {
  month: Month
  /** Spending rows of earlier months; rows outside the window are ignored. */
  history: readonly CategorySpending[]
  /** Every expense category (archived too, so their spending still rolls up to the parent). */
  categories: readonly BudgetCategoryRef[]
}): BudgetSuggestion[] {
  const earliest = shiftMonth(month, -SUGGESTION_MAX_MONTHS)
  const inWindow = history.filter((r) => r.month >= earliest && r.month < month && r.spentBase > 0n)
  const first = inWindow.reduce<Month | null>(
    (min, r) => (min === null || r.month < min ? r.month : min),
    null,
  )
  if (first === null) return []

  const months: Month[] = []
  for (let m = first; m < month; m = shiftMonth(m, 1)) months.push(m)
  const indexes = months.map((m) =>
    indexSpending(
      inWindow.filter((r) => r.month === m),
      categories,
    ),
  )

  const suggest = (key: BudgetKey): BudgetSuggestion | null => {
    const median = medianOf(indexes.map((index) => spentFor(index, key)))
    if (median <= 0n) return null
    return {
      categoryId: key,
      amountBase: roundToStep(median, suggestionStep(median)),
      months: months.length,
    }
  }

  return [null, ...categories.filter((c) => !c.parentId && !c.archived).map((c) => c.id)]
    .map(suggest)
    .filter((s): s is BudgetSuggestion => s !== null)
}
