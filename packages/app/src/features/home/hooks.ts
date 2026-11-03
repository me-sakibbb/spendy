import { indexSpending, monthlyLimit, safeToSpend } from '@spendy/core'
import { useMemo } from 'react'

import { useCategories } from '../categories/hooks'
import {
  expenseCategoryRefs,
  formatBdt,
  useBudgets,
  useDaySpending,
  useSpending,
} from '../budgets/hooks'
import { useToday } from '../month/hooks'

export type SafeToSpendView =
  | { state: 'noBudget' }
  | {
      state: 'ready'
      /** False once today's spending passes the day's allowance. */
      withinToday: boolean
      /** Safe to spend today, or today's overspend. */
      amountLabel: string
      percent: number
      overMonth: boolean
      /** "৳18,600.00 left this month · 15 days to go". */
      monthLabel: string
      /** "Spent today ৳250.00". */
      spentTodayLabel: string
      /** "Tomorrow: ৳1,180.00 a day"; null on the month's last day. */
      tomorrowLabel: string | null
    }

function daysLabel(days: number) {
  return days === 1 ? 'last day' : `${days} days to go`
}

/**
 * Daily safe-to-spend for the Home card (F19, system-design 5). Recalculates at Dhaka midnight
 * (useToday) and after every ledger or budget write (cache invalidation).
 */
export function useSafeToSpend() {
  const today = useToday()
  const categories = useCategories()
  const budgets = useBudgets(today.month)
  const spending = useSpending(today.month, today.month)
  const spentToday = useDaySpending(today.day)

  const data = useMemo((): SafeToSpendView | null => {
    if (!categories.data || !budgets.data || !spending.data || spentToday.data === undefined) {
      return null
    }
    const refs = expenseCategoryRefs(categories.data)
    const limit = monthlyLimit(budgets.data, refs)
    if (limit === null) return { state: 'noBudget' }

    const spentMonth = indexSpending(spending.data, refs).total
    const result = safeToSpend({
      limit,
      spentBeforeToday: spentMonth - spentToday.data,
      spentToday: spentToday.data,
      daysLeft: today.daysLeft,
    })
    const withinToday = result.safeToday >= 0n
    const overMonth = result.remainingMonth < 0n
    return {
      state: 'ready',
      withinToday,
      amountLabel: formatBdt(withinToday ? result.safeToday : -result.safeToday),
      percent: result.percent,
      overMonth,
      monthLabel: overMonth
        ? `${formatBdt(-result.remainingMonth)} over this month · ${daysLabel(today.daysLeft)}`
        : `${formatBdt(result.remainingMonth)} left this month · ${daysLabel(today.daysLeft)}`,
      spentTodayLabel: `Spent today ${formatBdt(spentToday.data)}`,
      tomorrowLabel:
        result.tomorrowAllowance === null
          ? null
          : result.tomorrowAllowance <= 0n
            ? 'Nothing left for the rest of the month'
            : `Tomorrow: ${formatBdt(result.tomorrowAllowance)} a day`,
    }
  }, [categories.data, budgets.data, spending.data, spentToday.data, today.daysLeft])

  return {
    data,
    isError: categories.isError || budgets.isError || spending.isError || spentToday.isError,
    refetch: () =>
      void Promise.all([
        categories.refetch(),
        budgets.refetch(),
        spending.refetch(),
        spentToday.refetch(),
      ]),
  }
}
