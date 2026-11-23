import {
  BASE_CURRENCY,
  dayKey,
  describeRecurringSchedule,
  formatMoney,
  normalizedMonthlyMinor,
  recurringDueState,
  toBase,
  uuidv7,
  type DayKey,
  type RecurringDueInfo,
} from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'

import type { ConfirmRecurringDraft, RecurringRule } from '../../data/ledger'
import { queryKeys } from '../../lib/query-keys'
import { useHaptics, useLedger, useServices } from '../../provider/services'
import { useAccounts, useRates } from '../accounts/hooks'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useCategories } from '../categories/hooks'
import { useToday } from '../month/hooks'
import { useToast } from '../toast/toast'
import { useInvalidateLedger } from '../transactions/hooks'

export type RecurringRuleItem = RecurringRule & {
  accountName: string
  accountScale: number
  accountArchived: boolean
  categoryName: string
  categoryIcon: string
  categoryColor: string
  amountLabel: string
  /** Estimated monthly equivalent in BDT poisha (for the hero fixed-cost summary). */
  monthlyBaseAmount: bigint
  /** Single occurrence value in BDT poisha at today's rate. */
  baseAmount: bigint
  scheduleLabel: string
  due: RecurringDueInfo
  /** True when confirm-mode and due today or overdue. */
  needsAction: boolean
}

export type RecurringSummary = {
  monthlyOutflowBase: bigint
  monthlyOutflowLabel: string
  monthlyIncomeBase: bigint
  monthlyIncomeLabel: string
  dueSoonCount: number
  dueSoonTotalBase: bigint
  dueSoonTotalLabel: string
  dueNowCount: number
  activeCount: number
}

export function useInvalidateRecurring() {
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.recurringRules(userId) })
}

/** All live recurring rules enriched with category, account, FX, schedule label and due state (F10). */
export function useRecurringRules() {
  const ledger = useLedger()
  const userId = useSession().session?.user.id
  const today = useToday()
  const accounts = useAccounts()
  const categories = useCategories()
  const rates = useRates()

  const query = useQuery({
    queryKey: queryKeys.recurringRules(userId),
    enabled: Boolean(userId),
    queryFn: () => ledger.listRecurringRules(),
  })

  const data = useMemo(() => {
    if (!query.data) return null
    const accountById = new Map((accounts.data ?? []).map((a) => [a.id, a]))
    const catById = categories.data?.byId

    const items: RecurringRuleItem[] = query.data.map((rule) => {
      const account = accountById.get(rule.accountId)
      const scale = account?.scale ?? 2
      const category = catById?.get(rule.categoryId)
      const due = recurringDueState(
        {
          nextDueDate: rule.nextDueDate,
          remindDaysBefore: rule.remindDaysBefore,
          pausedAt: rule.pausedAt,
          endsAt: rule.endsAt,
          remainingOccurrences: rule.remainingOccurrences,
        },
        today.day,
      )
      const schedule = {
        freq: rule.freq,
        intervalUnit: rule.intervalUnit,
        intervalCount: rule.intervalCount,
        byWeekday: rule.byWeekday,
        byMonthday: rule.byMonthday,
      }
      const scheduleLabel = describeRecurringSchedule(schedule, rule.nextDueDate)
      const baseAmount =
        rule.asset === BASE_CURRENCY
          ? rule.amount
          : rates.data
            ? (toBase(rule.amount, rule.asset, scale, rates.data) ?? rule.amount)
            : rule.amount
      const monthlyBaseAmount = normalizedMonthlyMinor(baseAmount, schedule)
      const sign = rule.kind === 'income' ? '+' : ''
      const amountLabel = `${sign}${formatMoney(rule.amount, rule.asset, scale)}`
      const needsAction =
        rule.mode === 'confirm' && (due.state === 'overdue' || due.state === 'due_today')

      return {
        ...rule,
        accountName: account?.name ?? 'Deleted account',
        accountScale: scale,
        accountArchived: account?.archived ?? true,
        categoryName: category?.name ?? (rule.kind === 'income' ? 'Income' : 'Bill'),
        categoryIcon: category?.icon ?? 'repeat',
        categoryColor: category?.color ?? '#3DDC97',
        amountLabel,
        monthlyBaseAmount,
        baseAmount,
        scheduleLabel,
        due,
        needsAction,
      }
    })

    const dueNow = items
      .filter((i) => i.needsAction)
      .sort((a, b) => a.due.daysDelta - b.due.daysDelta)
    const active = items
      .filter((i) => i.due.state !== 'paused' && i.due.state !== 'ended')
      .sort((a, b) => a.due.daysDelta - b.due.daysDelta)
    const upcoming = active.filter((i) => !i.needsAction)
    const paused = items.filter((i) => i.due.state === 'paused' || i.due.state === 'ended')

    let monthlyOutflowBase = 0n
    let monthlyIncomeBase = 0n
    let dueSoonCount = 0
    let dueSoonTotalBase = 0n

    for (const item of active) {
      if (item.kind === 'expense') {
        monthlyOutflowBase += item.monthlyBaseAmount
        if (item.due.daysDelta <= 7) {
          dueSoonCount += 1
          dueSoonTotalBase += item.baseAmount
        }
      } else {
        monthlyIncomeBase += item.monthlyBaseAmount
      }
    }

    const summary: RecurringSummary = {
      monthlyOutflowBase,
      monthlyOutflowLabel: formatMoney(monthlyOutflowBase, BASE_CURRENCY, 2),
      monthlyIncomeBase,
      monthlyIncomeLabel: `+${formatMoney(monthlyIncomeBase, BASE_CURRENCY, 2)}`,
      dueSoonCount,
      dueSoonTotalBase,
      dueSoonTotalLabel: formatMoney(dueSoonTotalBase, BASE_CURRENCY, 2),
      dueNowCount: dueNow.length,
      activeCount: active.length,
    }

    return { items, dueNow, active, upcoming, paused, summary }
  }, [query.data, accounts.data, categories.data, rates.data, today.day])

  return {
    data,
    isPending: query.isPending || accounts.isPending || categories.isPending,
    isError: query.isError,
    refetch: () => query.refetch(),
  }
}

export function useRecurringRule(id: string | undefined) {
  const list = useRecurringRules()
  const rule = useMemo(
    () => (id ? (list.data?.items.find((r) => r.id === id) ?? null) : null),
    [list.data, id],
  )
  return {
    rule,
    isPending: list.isPending,
    isError: list.isError,
    refetch: list.refetch,
  }
}

/** Confirms a due occurrence: logs the transaction (editable amount/account) and advances next due date. */
export function useConfirmRecurring() {
  const ledger = useLedger()
  const { randomBytes } = useServices()
  const haptics = useHaptics()
  const toast = useToast()
  const invalidateLedger = useInvalidateLedger()
  const invalidateRecurring = useInvalidateRecurring()

  return useMutation({
    mutationFn: async (input: Omit<ConfirmRecurringDraft, 'txId' | 'updatedAt'>) => {
      const now = new Date().toISOString()
      const txId = uuidv7(randomBytes(10))
      const ok = await ledger.confirmRecurringOccurrence({
        ...input,
        txId,
        updatedAt: now,
      })
      if (!ok) throw new Error('Could not log this bill. Please refresh and try again.')
      return { txId, note: input.note }
    },
    onSuccess: async ({ note }) => {
      haptics.success()
      await Promise.all([invalidateLedger(), invalidateRecurring()])
      toast.show({ message: `Logged "${note}"` })
    },
    onError: (err) => {
      toast.show({ message: errorMessage(err) })
    },
  })
}

/** Skips the current occurrence and advances next_due_date without logging a transaction. */
export function useSkipRecurring() {
  const ledger = useLedger()
  const haptics = useHaptics()
  const toast = useToast()
  const invalidateRecurring = useInvalidateRecurring()

  return useMutation({
    mutationFn: async ({ ruleId, note }: { ruleId: string; note: string }) => {
      const ok = await ledger.skipRecurringOccurrence(ruleId, new Date().toISOString())
      if (!ok) throw new Error('Could not skip this cycle.')
      return note
    },
    onSuccess: async (note) => {
      haptics.tap()
      await invalidateRecurring()
      toast.show({ message: `Skipped "${note}" for this cycle` })
    },
    onError: (err) => {
      toast.show({ message: errorMessage(err) })
    },
  })
}

/** Pauses or resumes a recurring rule. */
export function useToggleRecurringPaused() {
  const ledger = useLedger()
  const haptics = useHaptics()
  const toast = useToast()
  const invalidateRecurring = useInvalidateRecurring()

  return useMutation({
    mutationFn: async ({ ruleId, paused }: { ruleId: string; paused: boolean }) => {
      const ok = await ledger.setRecurringRulePaused(ruleId, paused, new Date().toISOString())
      if (!ok) throw new Error('Could not update schedule status.')
      return paused
    },
    onSuccess: async (paused) => {
      haptics.tap()
      await invalidateRecurring()
      toast.show({ message: paused ? 'Schedule paused' : 'Schedule resumed' })
    },
    onError: (err) => {
      toast.show({ message: errorMessage(err) })
    },
  })
}

/** Soft-deletes a recurring rule with an Undo toast (matches F9/F28). */
export function useDeleteRecurring() {
  const ledger = useLedger()
  const haptics = useHaptics()
  const toast = useToast()
  const invalidateRecurring = useInvalidateRecurring()

  return useMutation({
    mutationFn: async ({ id, note }: { id: string; note: string }) => {
      const ok = await ledger.deleteRecurringRule(id, new Date().toISOString())
      if (!ok) throw new Error('Already deleted or modified.')
      return { id, note }
    },
    onSuccess: async ({ id, note }) => {
      haptics.tap()
      await invalidateRecurring()
      toast.show({
        message: `Deleted "${note}"`,
        actionLabel: 'Undo',
        onAction: () => {
          void ledger
            .restoreRecurringRule(id, new Date().toISOString())
            .then(() => invalidateRecurring())
        },
      })
    },
    onError: (err) => {
      toast.show({ message: errorMessage(err) })
    },
  })
}

export function todayDayKey(): DayKey {
  return dayKey(new Date())
}
