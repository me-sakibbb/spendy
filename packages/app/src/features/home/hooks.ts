import {
  computeLowBalanceAlerts,
  convertMinor,
  FIAT_CURRENCIES,
  formatMonthLabel,
  formatWeekdayShort,
  indexSpending,
  monthlyLimit,
  monthRange,
  safeToSpend,
  shiftDay,
  shiftMonth,
  type BudgetLevel,
  type LoanDirection,
  type LoanDueState,
} from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import type { SmsImport } from '../../data/ledger'
import { queryKeys } from '../../lib/query-keys'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useAnalytics, useHaptics, useLedger, useServices } from '../../provider/services'
import {
  useAccounts,
  useNetWorth,
  useRates,
  useReorderHomeAccounts,
  type Account,
} from '../accounts/hooks'
import { useTransactionDetails, useTransactionRows, type ActivityRowItem } from '../activity/hooks'
import { useSession } from '../auth/session'
import {
  budgetRowsFor,
  expenseCategoryRefs,
  formatBdt,
  formatBdtWhole,
  rolloverItems,
  useBudgets,
  useDaySpending,
  useRolloverDecisions,
  useSpending,
  type PaceTone,
} from '../budgets/hooks'
import { useCategories } from '../categories/hooks'
import { useContacts } from '../contacts/hooks'
import { useLoans } from '../loans/hooks'
import { useReceivables } from '../receivables/hooks'
import { useConfirmBillSheet, useRecurringRules, type RecurringRuleItem } from '../recurring'
import {
  useConfirmSmsImport,
  useDismissSmsImport,
  usePendingSmsImports,
  useSmsScanner,
} from '../sms'
import { useToday } from '../month/hooks'
import { useProfile } from '../profile/hooks'
import { useMonthSummaryTile } from '../reports/hooks'
import { quickCategories, useQuickAddDefaults, useTransactionList } from '../transactions/hooks'
import { useTransferPairs } from '../transfers/hooks'

/** Shown in place of every amount while amounts are hidden. */
export const HIDDEN_AMOUNT = '৳ ••••'

const QUICK_LOG_COUNT = 6
const REMINDERS_WINDOW_DAYS = 7
const RECENT_COUNT = 5
const WATCHLIST_COUNT = 3
const RHYTHM_DAYS = 7
const HIDE_AMOUNTS_KEY = 'spendy.home.hideAmounts'

// ---------------------------------------------------------------------------
// Hide amounts (device setting)
// ---------------------------------------------------------------------------

/** Hides every amount on Home (in public). Remembered on this device only. */
export function useHideAmounts() {
  const { storage } = useServices()
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: queryKeys.hideAmounts,
    staleTime: Infinity,
    queryFn: async () => (await storage.getItem(HIDE_AMOUNTS_KEY).catch(() => null)) === '1',
  })

  const save = useMutation({
    mutationFn: async (hidden: boolean) => {
      // Flip at once; persisting is best effort.
      queryClient.setQueryData(queryKeys.hideAmounts, hidden)
      await storage.setItem(HIDE_AMOUNTS_KEY, hidden ? '1' : '0').catch(() => undefined)
    },
  })

  const hidden = query.data ?? false
  return { hidden, toggle: () => save.mutate(!hidden) }
}

// ---------------------------------------------------------------------------
// Safe to spend (hero)
// ---------------------------------------------------------------------------

export type { PaceTone }

export type SafeToSpendView =
  | { state: 'noBudget'; spentToday: bigint }
  | {
      state: 'ready'
      /** Amount spent today (BDT poisha), shown as the hero number. */
      spentToday: bigint
      /** False once today's spending passes the day's allowance. */
      withinToday: boolean
      /** Share of today's allowance left, 0-100, for the progress bar. */
      leftPercent: number
      /** "৳750 left today" or "৳200 over today". */
      leftLabel: string
      /** Today's allowance `(B − S) / D`, the reference line in the 7-day chart. */
      dailyAllowance: bigint
    }

/**
 * Daily spending and remaining allowance for the Home hero (F19, system-design 5). Recalculates
 * at Dhaka midnight (useToday) and after every ledger or budget write (cache invalidation).
 */
export function useSafeToSpend() {
  const today = useToday()
  const categories = useCategories()
  const budgets = useBudgets(today.month)
  // Last month too, so the watchlist's rollover check shares this query.
  const spending = useSpending(shiftMonth(today.month, -1), today.month)
  const spentToday = useDaySpending(today.day)

  const data = useMemo((): SafeToSpendView | null => {
    if (!categories.data || !budgets.data || !spending.data || spentToday.data === undefined) {
      return null
    }
    const refs = expenseCategoryRefs(categories.data)
    const limit = monthlyLimit(budgets.data, refs)
    if (limit === null) return { state: 'noBudget', spentToday: spentToday.data }

    const spentMonth = indexSpending(
      spending.data.filter((r) => r.month === today.month),
      refs,
    ).total
    const result = safeToSpend({
      limit,
      spentBeforeToday: spentMonth - spentToday.data,
      spentToday: spentToday.data,
      daysLeft: today.daysLeft,
    })
    const withinToday = result.safeToday >= 0n
    const leftPercent =
      withinToday && result.dailyAllowance > 0n
        ? Math.min(
            100,
            Math.max(0, Number((result.safeToday * 1000n) / result.dailyAllowance) / 10),
          )
        : 0
    return {
      state: 'ready',
      spentToday: spentToday.data,
      withinToday,
      leftPercent,
      leftLabel: withinToday
        ? `${formatBdt(result.safeToday)} left today`
        : `${formatBdt(-result.safeToday)} over today`,
      dailyAllowance: result.dailyAllowance,
    }
  }, [categories.data, budgets.data, spending.data, spentToday.data, today.month, today.daysLeft])

  return {
    data,
    isError: categories.isError || budgets.isError || spending.isError || spentToday.isError,
    refetch: () =>
      Promise.all([
        categories.refetch(),
        budgets.refetch(),
        spending.refetch(),
        spentToday.refetch(),
      ]),
  }
}

// ---------------------------------------------------------------------------
// Reminders (due payments, upcoming bills, loan collection & pay dates)
// ---------------------------------------------------------------------------

export type ReminderItem =
  | {
      kind: 'loan'
      id: string
      direction: LoanDirection
      title: string
      subtitle: string
      dueLabel: string
      dueState: LoanDueState
      amountLabel: string
      daysDelta: number
    }
  | {
      kind: 'recurring'
      id: string
      entryKind: 'expense' | 'income'
      icon: string
      color: string
      title: string
      subtitle: string
      dueLabel: string
      dueState: 'overdue' | 'due_today' | 'due_soon' | 'upcoming'
      amountLabel: string
      needsAction: boolean
      rule: RecurringRuleItem
      daysDelta: number
    }
  | {
      kind: 'receivable'
      id: string
      title: string
      subtitle: string
      dueLabel: string
      dueState: LoanDueState
      amountLabel: string
      daysDelta: number
    }
  | {
      kind: 'disbursement'
      id: string
      title: string
      subtitle: string
      dueLabel: string
      dueState: LoanDueState
      amountLabel: string
      daysDelta: number
    }

/** Open loans (F29), recurring bills (F10), and receivables/disbursements (F53-F54). */
export function useReminders(options?: { windowDays?: number | null }) {
  const windowDays = options?.windowDays === undefined ? REMINDERS_WINDOW_DAYS : options.windowDays
  const loans = useLoans()
  const recurring = useRecurringRules()
  const receivables = useReceivables()

  const items = useMemo((): ReminderItem[] => {
    const out: ReminderItem[] = []

    if (recurring.data) {
      for (const rule of recurring.data.active) {
        if (windowDays !== null && rule.due.daysDelta > windowDays) continue
        const dueState =
          rule.due.state === 'overdue'
            ? 'overdue'
            : rule.due.state === 'due_today'
              ? 'due_today'
              : rule.due.state === 'due_soon'
                ? 'due_soon'
                : 'upcoming'
        out.push({
          kind: 'recurring',
          id: rule.id,
          entryKind: rule.kind,
          icon: rule.categoryIcon,
          color: rule.categoryColor,
          title: rule.note,
          subtitle:
            rule.mode === 'auto'
              ? `${rule.due.label} · Auto · ${rule.accountName}`
              : `${rule.due.label} · ${rule.accountName}`,
          dueLabel: rule.due.label,
          dueState,
          amountLabel: rule.amountLabel,
          needsAction: rule.needsAction,
          rule,
          daysDelta: rule.due.daysDelta,
        })
      }
    }

    if (loans.data) {
      for (const loan of loans.data.items) {
        if (
          loan.status === 'settled' ||
          loan.dueAt === null ||
          loan.dueDaysDelta === null ||
          (windowDays !== null && loan.dueDaysDelta > windowDays)
        ) {
          continue
        }
        const dueLabel = loan.dueLabel ?? 'Due soon'
        out.push({
          kind: 'loan',
          id: loan.id,
          direction: loan.direction,
          title:
            loan.direction === 'lent'
              ? `Collect from ${loan.contactName}`
              : `Pay ${loan.contactName}`,
          subtitle: loan.note ? `${dueLabel} · ${loan.note}` : dueLabel,
          dueLabel,
          dueState: loan.dueState,
          amountLabel: loan.remainingLabel,
          daysDelta: loan.dueDaysDelta,
        })
      }
    }

    if (receivables.data) {
      for (const rec of receivables.data.items) {
        if (rec.status === 'settled') continue
        if (
          rec.remainingToReceive > 0n &&
          rec.expectedAt &&
          rec.dueDaysDelta !== null &&
          (windowDays === null || rec.dueDaysDelta <= windowDays)
        ) {
          const dueLabel = rec.dueLabel ?? 'Expected soon'
          out.push({
            kind: 'receivable',
            id: rec.id,
            title: `Receive: ${rec.title}`,
            subtitle: `${dueLabel} · ${rec.payerLabel}`,
            dueLabel,
            dueState: rec.dueState,
            amountLabel: rec.remainingToReceiveLabel,
            daysDelta: rec.dueDaysDelta,
          })
        } else if (rec.netDisbursementBalance > 0n) {
          out.push({
            kind: 'disbursement',
            id: rec.id,
            title: `Disburse: ${rec.title}`,
            subtitle: `Held to pay out · ${rec.netDisbursementLabel}`,
            dueLabel: 'Pending payout',
            dueState: 'due_soon',
            amountLabel: rec.netDisbursementLabel,
            daysDelta: 1,
          })
        }
      }
    }

    return out.sort((a, b) => a.daysDelta - b.daysDelta)
  }, [loans.data, recurring.data, receivables.data, windowDays])

  return {
    items,
    isPending: loans.isPending || recurring.isPending || receivables.isPending,
    isError: loans.isError || recurring.isError || receivables.isError,
    refetch: () => Promise.all([loans.refetch(), recurring.refetch(), receivables.refetch()]),
  }
}

/** Shared navigation and confirm-bill sheet actions for reminder rows (Home & Activity). */
export function useReminderActions() {
  const router = useAppRouter()
  const confirmBill = useConfirmBillSheet()

  return {
    confirmBill,
    openReminder: (item: ReminderItem) => {
      if (item.kind === 'loan') {
        router.push(ROUTES.loan(item.id))
      } else if (item.kind === 'receivable' || item.kind === 'disbursement') {
        router.push(ROUTES.receivable(item.id))
      } else if (item.needsAction) {
        confirmBill.open(item.rule)
      } else {
        router.push(ROUTES.recurringDetail(item.id))
      }
    },
    quickConfirm: (item: Extract<ReminderItem, { kind: 'recurring' }>) => {
      confirmBill.open(item.rule)
    },
  }
}

// ---------------------------------------------------------------------------
// Quick log
// ---------------------------------------------------------------------------

export type QuickLogItem = { id: string; name: string; icon: string; color: string }

/** Recent expense categories; a tap opens quick add with the category picked (F8). */
export function useQuickLog() {
  const categories = useCategories()
  const defaults = useQuickAddDefaults()

  const items = useMemo(
    (): QuickLogItem[] | null =>
      categories.data && defaults.data
        ? quickCategories(categories.data, defaults.data, 'expense', QUICK_LOG_COUNT).map((c) => ({
            id: c.id,
            name: c.name,
            icon: c.icon,
            color: c.color,
          }))
        : null,
    [categories.data, defaults.data],
  )

  return { items, refetch: () => Promise.all([categories.refetch(), defaults.refetch()]) }
}

// ---------------------------------------------------------------------------
// Last 7 days
// ---------------------------------------------------------------------------

export type RhythmBar = {
  day: string
  label: string
  /** Bar height as a share of the chart, 0-100. */
  heightPercent: number
  isToday: boolean
  /** Spent more than today's daily allowance. */
  over: boolean
  a11yLabel: string
}

export type SpendRhythmView = {
  bars: RhythmBar[]
  totalLabel: string
  averageLabel: string
  /** Allowance line height, 0-100; null without a budget. */
  allowancePercent: number | null
  allowanceLabel: string | null
}

function percentOf(value: bigint, max: bigint) {
  return max > 0n ? Number((value * 1000n) / max) / 10 : 0
}

/** The last 7 Dhaka days of spending from the daily aggregates (never the ledger). */
export function useSpendRhythm(dailyAllowance: bigint | null) {
  const today = useToday()
  const ledger = useLedger()
  const userId = useSession().session?.user.id
  const from = shiftDay(today.day, -(RHYTHM_DAYS - 1))

  const query = useQuery({
    queryKey: queryKeys.daySpendingRange(userId, from, today.day),
    enabled: Boolean(userId),
    queryFn: () => ledger.listDaySpending(from, today.day),
  })

  const data = useMemo((): SpendRhythmView | null => {
    if (!query.data) return null
    const byDay = new Map(query.data.map((d) => [d.day, d.spentBase]))
    const days = Array.from({ length: RHYTHM_DAYS }, (_, i) => {
      const day = shiftDay(from, i)
      return { day, spent: byDay.get(day) ?? 0n }
    })
    const allowance = dailyAllowance !== null && dailyAllowance > 0n ? dailyAllowance : null
    const max = days.reduce((m, d) => (d.spent > m ? d.spent : m), allowance ?? 0n)
    const total = days.reduce((sum, d) => sum + d.spent, 0n)
    return {
      bars: days.map(({ day, spent }) => ({
        day,
        label: day === today.day ? 'Today' : formatWeekdayShort(day),
        heightPercent: percentOf(spent, max),
        isToday: day === today.day,
        over: allowance !== null && spent > allowance,
        a11yLabel: `${formatWeekdayShort(day)}: ${formatBdtWhole(spent)}`,
      })),
      totalLabel: formatBdtWhole(total),
      averageLabel: `${formatBdtWhole(total / BigInt(RHYTHM_DAYS))} a day`,
      allowancePercent: allowance === null ? null : percentOf(allowance, max),
      allowanceLabel: allowance === null ? null : `${formatBdtWhole(allowance)} allowance`,
    }
  }, [query.data, from, today.day, dailyAllowance])

  return { data, isError: query.isError, refetch: () => query.refetch() }
}

// ---------------------------------------------------------------------------
// Needs attention
// ---------------------------------------------------------------------------

export type WatchItem = {
  key: string
  title: string
  subtitle: string
  icon: string
  color: string
  /** Budget rows only. */
  progress: { percent: number; level: BudgetLevel } | null
  valueLabel: string
  over: boolean
}

/** Budgets at 80% or more, and last month's leftovers waiting for a carry-over choice. */
export function useWatchlist() {
  const today = useToday()
  const prevMonth = shiftMonth(today.month, -1)
  const categories = useCategories()
  const budgets = useBudgets(today.month)
  const prevBudgets = useBudgets(prevMonth)
  const spending = useSpending(prevMonth, today.month)
  const decisions = useRolloverDecisions(prevMonth, (prevBudgets.data?.length ?? 0) > 0)

  const items = useMemo((): WatchItem[] | null => {
    const cats = categories.data
    if (!cats || !budgets.data || !spending.data) return null
    const refs = expenseCategoryRefs(cats)
    const index = indexSpending(
      spending.data.filter((r) => r.month === today.month),
      refs,
    )
    const { overall, rows } = budgetRowsFor(budgets.data, index, cats)
    const budgetItems = [...(overall ? [overall] : []), ...rows]
      .filter((r) => r.progress.level !== 'ok')
      .sort((a, b) => b.progress.percent - a.progress.percent)
      .map((r): WatchItem => {
        const over = r.progress.remaining < 0n
        return {
          key: `budget:${r.key ?? 'overall'}`,
          title: r.name,
          subtitle: `${formatBdtWhole(r.progress.spent)} of ${formatBdtWhole(r.progress.limit)}`,
          icon: r.icon,
          color: r.color,
          progress: { percent: r.progress.percent, level: r.progress.level },
          valueLabel: over
            ? `${formatBdtWhole(-r.progress.remaining)} over`
            : `${formatBdtWhole(r.progress.remaining)} left`,
          over,
        }
      })

    const rollover =
      decisions.data && prevBudgets.data
        ? rolloverItems({
            month: today.month,
            prevBudgets: prevBudgets.data,
            prevIndex: indexSpending(
              spending.data.filter((r) => r.month === prevMonth),
              refs,
            ),
            decisions: decisions.data,
            budgets: budgets.data,
            categories: cats,
          })
        : []
    const rolloverItem: WatchItem[] =
      rollover.length > 0
        ? [
            {
              key: 'rollover',
              title: `Carry over from ${formatMonthLabel(prevMonth).split(' ')[0] ?? ''}`,
              subtitle: `${rollover.length} ${rollover.length === 1 ? 'budget' : 'budgets'} to decide`,
              icon: 'rotate-ccw',
              color: '',
              progress: null,
              valueLabel: 'Review',
              over: false,
            },
          ]
        : []
    return [...rolloverItem, ...budgetItems].slice(0, WATCHLIST_COUNT)
  }, [
    categories.data,
    budgets.data,
    prevBudgets.data,
    spending.data,
    decisions.data,
    today.month,
    prevMonth,
  ])

  return {
    items,
    refetch: () => Promise.all([budgets.refetch(), prevBudgets.refetch(), decisions.refetch()]),
  }
}

// ---------------------------------------------------------------------------
// Recent activity
// ---------------------------------------------------------------------------

/** This month's latest transactions, with the shared details sheet (F9). */
export function useRecentActivity() {
  const today = useToday()
  const filter = useMemo(() => monthRange(today.month), [today.month])
  const list = useTransactionList(filter)
  const transactions = useMemo(
    () => list.data?.pages[0]?.items.slice(0, RECENT_COUNT) ?? [],
    [list.data],
  )
  const rows: ActivityRowItem[] = useTransactionRows(transactions)
  const details = useTransactionDetails(transactions)

  return {
    rows,
    isPending: list.isPending,
    isError: list.isError,
    emptyLabel: `Nothing logged in ${formatMonthLabel(today.month).split(' ')[0] ?? ''} yet.`,
    refetch: () => list.refetch(),
    details,
  }
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export type HomeAccountBalance = {
  id: string
  name: string
  icon: string
  color: string
  balanceLabel: string
}

export type LowBalanceAlertView = {
  accountId: string
  title: string
  subtitle: string
  action: {
    label: string
    fromAccountId?: string
    toAccountId: string
  }
}

/** Everything Home shows, composed from the section hooks above. */
export function useHomeScreen() {
  const router = useAppRouter()
  const haptics = useHaptics()
  const analytics = useAnalytics()
  const reorderHome = useReorderHomeAccounts()
  const profile = useProfile().data
  const name = profile?.display_name
  const hide = useHideAmounts()
  const safe = useSafeToSpend()
  const ready = safe.data?.state === 'ready' ? safe.data : null
  const quickLog = useQuickLog()
  const reminders = useReminders()
  const reminderActions = useReminderActions()
  const rhythm = useSpendRhythm(ready?.dailyAllowance ?? null)
  const watchlist = useWatchlist()
  const recent = useRecentActivity()
  const netWorth = useNetWorth()
  const rates = useRates().data
  const transferPairs = useTransferPairs()
  const monthSummary = useMonthSummaryTile()
  const [refreshing, setRefreshing] = useState(false)

  const hidden = hide.hidden
  const hero = useMemo(() => {
    if (!safe.data || safe.data.state !== 'ready' || !hidden) return safe.data
    return {
      ...safe.data,
      leftLabel: safe.data.withinToday ? `${HIDDEN_AMOUNT} left today` : 'Over today’s allowance',
    }
  }, [safe.data, hidden])

  const reminderItems = useMemo(
    () =>
      hidden
        ? reminders.items.map((item) => ({ ...item, amountLabel: HIDDEN_AMOUNT }))
        : reminders.items,
    [reminders.items, hidden],
  )

  const rhythmView = useMemo(
    () =>
      rhythm.data && hidden
        ? {
            ...rhythm.data,
            totalLabel: HIDDEN_AMOUNT,
            averageLabel: '',
            allowanceLabel: null,
            bars: rhythm.data.bars.map((b) => ({ ...b, a11yLabel: b.label })),
          }
        : rhythm.data,
    [rhythm.data, hidden],
  )

  const watchItems = useMemo(
    () =>
      watchlist.items?.map((item) =>
        hidden && item.progress
          ? { ...item, subtitle: `${item.progress.percent}% used`, valueLabel: '' }
          : item,
      ) ?? null,
    [watchlist.items, hidden],
  )

  const recentRows = useMemo(
    () => (hidden ? recent.rows.map((r) => ({ ...r, amountLabel: HIDDEN_AMOUNT })) : recent.rows),
    [recent.rows, hidden],
  )

  const monthSummaryView = useMemo(
    () =>
      monthSummary.data && hidden
        ? { ...monthSummary.data, amountLabel: HIDDEN_AMOUNT }
        : monthSummary.data,
    [monthSummary.data, hidden],
  )

  const netWorthView = netWorth.data
    ? {
        totalLabel: hidden ? HIDDEN_AMOUNT : netWorth.data.totalLabel,
        accountsLabel: `${netWorth.data.active.length} ${
          netWorth.data.active.length === 1 ? 'account' : 'accounts'
        }`,
      }
    : null

  const homeBalances = useMemo((): HomeAccountBalance[] | null => {
    if (!netWorth.data) return null
    return netWorth.data.active
      .filter((a) => a.showOnHome)
      .map((a) => ({
        id: a.id,
        name: a.name,
        icon: a.icon,
        color: a.color,
        balanceLabel: hidden ? HIDDEN_AMOUNT : a.balanceLabel,
      }))
  }, [netWorth.data, hidden])

  const lowBalanceAlerts = useMemo((): LowBalanceAlertView[] => {
    if (!netWorth.data) return []
    const inputs = netWorth.data.active.map((acc) => {
      let balanceBase: bigint | null = null
      if (acc.asset === 'BDT') {
        balanceBase = acc.balance
      } else if (acc.asset === 'USD' && rates?.usdBdt) {
        balanceBase = convertMinor(acc.balance, acc.scale, rates.usdBdt, FIAT_CURRENCIES.BDT.scale)
      }
      return {
        id: acc.id,
        name: acc.name,
        type: acc.type,
        asset: acc.asset,
        scale: acc.scale,
        balance: acc.balance,
        balanceBase,
        lowBalanceThresholdBase: acc.lowBalanceThresholdBase,
        isLiquid: acc.isLiquid,
        archived: acc.archived,
      }
    })
    return computeLowBalanceAlerts({
      accounts: inputs,
      transferPairs: transferPairs.data ?? [],
    }).map((alert) => ({
      accountId: alert.accountId,
      title: `Running low on ${alert.accountName}`,
      subtitle: hidden
        ? `Balance is below ${formatBdtWhole(alert.thresholdBase)}`
        : `${formatBdt(alert.balanceBase)} left · below ${formatBdtWhole(alert.thresholdBase)}`,
      action: alert.suggestion
        ? {
            label: alert.suggestion.actionLabel,
            fromAccountId: alert.suggestion.fromAccountId,
            toAccountId: alert.accountId,
          }
        : { label: 'Transfer', toAccountId: alert.accountId },
    }))
  }, [netWorth.data, rates?.usdBdt, transferPairs.data, hidden])

  const smsScanner = useSmsScanner()
  const pendingSms = usePendingSmsImports()
  const confirmSms = useConfirmSmsImport()
  const dismissSms = useDismissSmsImport()
  const [reviewingSms, setReviewingSms] = useState<SmsImport | null>(null)
  const smsAccounts = useAccounts()
  const smsCategories = useCategories()
  const smsLoans = useLoans()
  const smsContacts = useContacts()
  const smsReceivables = useReceivables()
  const smsRecurring = useRecurringRules()
  const smsAccountsById = useMemo(
    () => new Map<string, Account>((smsAccounts.data ?? []).map((a) => [a.id, a])),
    [smsAccounts.data],
  )
  const smsLoansById = useMemo(() => smsLoans.data?.byId ?? new Map(), [smsLoans.data])
  const smsOpenLoans = useMemo(
    () => (smsLoans.data?.items ?? []).filter((l) => l.status !== 'settled'),
    [smsLoans.data],
  )
  const smsContactsList = useMemo(() => smsContacts.data?.live ?? [], [smsContacts.data])
  const smsContactsById = useMemo(() => smsContacts.data?.byId ?? new Map(), [smsContacts.data])
  const smsReceivablesList = useMemo(() => smsReceivables.data?.items ?? [], [smsReceivables.data])
  const smsReceivablesById = useMemo(
    () => new Map(smsReceivablesList.map((r) => [r.id, r])),
    [smsReceivablesList],
  )
  const smsRecurringList = useMemo(() => smsRecurring.data?.active ?? [], [smsRecurring.data])
  const smsRecurringById = useMemo(
    () => new Map(smsRecurringList.map((r) => [r.id, r])),
    [smsRecurringList],
  )

  return {
    greeting: name ? `Hi, ${name}` : 'Spendy',
    hidden,
    toggleHidden: () => {
      haptics.tap()
      hide.toggle()
    },

    hero,
    heroError: safe.isError,
    retryHero: () => void safe.refetch(),

    homeBalances,
    lowBalanceAlerts,
    openTransfer: (fromAccountId: string | undefined, toAccountId: string) => {
      haptics.tap()
      router.push(ROUTES.addTransfer({ fromAccountId, toAccountId }))
    },
    reorderHomeBalances: (fromIndex: number, toIndex: number) => {
      if (!netWorth.data) return
      reorderHome.reorder(netWorth.data.active, fromIndex, toIndex)
      analytics.capture('home_balances_reordered')
    },

    quickLog: quickLog.items,
    logCategory: (categoryId: string) => {
      haptics.tap()
      router.push(ROUTES.addWithCategory(categoryId))
    },
    logOther: () => {
      haptics.tap()
      router.push(ROUTES.add)
    },

    reminders: reminderItems,
    remindersPending: reminders.isPending,
    confirmBill: reminderActions.confirmBill,
    openReminder: reminderActions.openReminder,

    rhythm: rhythmView,
    rhythmError: rhythm.isError,

    watchlist: watchItems,

    netWorth: netWorthView,

    monthSummary: monthSummaryView,

    recent: { ...recent, rows: recentRows },

    sms: {
      items: pendingSms.data ?? [],
      accounts: smsAccounts.data ?? [],
      accountsById: smsAccountsById,
      categories: smsCategories.data,
      categoriesById: smsCategories.data?.byId ?? new Map(),
      openLoans: smsOpenLoans,
      loansById: smsLoansById,
      contacts: smsContactsList,
      contactsById: smsContactsById,
      receivables: smsReceivablesList,
      receivablesById: smsReceivablesById,
      recurringRules: smsRecurringList,
      recurringById: smsRecurringById,
      isScanning: smsScanner.isScanning,
      reviewing: reviewingSms,
      isConfirming: confirmSms.isPending,
      isDismissing: dismissSms.isPending,
      scanNow: () => void smsScanner.scanNow(),
      openReview: (item: SmsImport) => setReviewingSms(item),
      closeReview: () => setReviewingSms(null),
      quickConfirm: (item: SmsImport) => {
        if (!item.accountId || !item.amount || !item.kind) return
        const acct = smsAccountsById.get(item.accountId)
        const peerAcct = item.peerAccountId ? smsAccountsById.get(item.peerAccountId) : undefined
        confirmSms.mutate({
          item,
          kind: item.kind,
          transferDirection: item.transferDirection,
          accountId: item.accountId,
          accountAsset: acct?.asset ?? item.asset ?? undefined,
          accountScale: acct?.scale,
          peerAccountId: item.peerAccountId,
          peerAsset: peerAcct?.asset,
          peerScale: peerAcct?.scale,
          amount: item.amount,
          fee: item.fee,
          title: item.title ?? item.senderAddress,
          categoryId: item.categoryId,
          loanId: item.loanId,
          contactId: item.contactId,
          loanDirection: item.loanDirection,
          receivableId: item.receivableId,
          recurringRuleId: item.recurringRuleId,
          occurredAt: item.receivedAt,
        })
      },
      confirmFromSheet: (input: Parameters<typeof confirmSms.mutate>[0]) => {
        void confirmSms.mutateAsync(input).then(() => setReviewingSms(null))
      },
      dismiss: (item: SmsImport) => dismissSms.mutate(item.id),
      dismissById: (id: string) => {
        void dismissSms.mutateAsync(id).then(() => setReviewingSms(null))
      },
    },

    refreshing,
    refresh: () => {
      setRefreshing(true)
      void Promise.allSettled([
        safe.refetch(),
        quickLog.refetch(),
        reminders.refetch(),
        rhythm.refetch(),
        watchlist.refetch(),
        recent.refetch(),
        netWorth.refetch(),
        transferPairs.refetch(),
        monthSummary.refetch(),
        pendingSms.refetch(),
        smsScanner.scanBackground(),
      ]).then(() => {
        setRefreshing(false)
        haptics.success()
      })
    },

    go: {
      budgets: () => router.push(ROUTES.budgets),
      activity: () => router.push(ROUTES.activity),
      money: () => router.push(ROUTES.money),
      account: (id: string) => router.push(ROUTES.account(id)),
      loans: () => router.push(ROUTES.loans),
      loan: (id: string) => router.push(ROUTES.loan(id)),
      recurring: () => router.push(ROUTES.recurring),
      reminders: () => router.push(ROUTES.activityReminders),
      reports: () => router.push(ROUTES.reports),
    },
  }
}

export type HomeScreenModel = ReturnType<typeof useHomeScreen>
