import {
  BASE_CURRENCY,
  budgetLimit,
  budgetProgress,
  childBudgetOverflow,
  FIAT_CURRENCIES,
  formatMoney,
  formatMonthLabel,
  indexSpending,
  rolloverLeftover,
  shiftMonth,
  spentFor,
  suggestBudgets,
  SUGGESTION_MAX_MONTHS,
  uuidv7,
  type BudgetCategoryRef,
  type BudgetKey,
  type BudgetProgress,
  type BudgetSuggestion,
  type DayKey,
  type Month,
  type SpendingIndex,
} from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import type {
  Budget,
  BudgetDraft,
  Category,
  RolloverChoice,
  RolloverDecision,
} from '../../data/ledger'
import { queryKeys } from '../../lib/query-keys'
import { useLedger, useServices } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useCategories, type Categories } from '../categories/hooks'
import { useSelectedMonth, useToday } from '../month/hooks'
import { useToast } from '../toast/toast'

/** Budgets are kept in BDT (system-design 3: they use base amounts). */
export function formatBdt(amount: bigint) {
  return formatMoney(amount, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale)
}

/** Whole taka for compact labels, e.g. "৳1,240" (poisha dropped, display only). */
export function formatBdtWhole(amount: bigint) {
  return formatBdt(amount - (amount % 100n)).replace(/\.00$/, '')
}

/** Signed amount with an explicit +/−, e.g. "+৳2,300.00". */
export function formatSignedBdt(amount: bigint) {
  return `${amount < 0n ? '−' : '+'}${formatBdt(amount < 0n ? -amount : amount)}`
}

function keyId(key: BudgetKey) {
  return key ?? 'overall'
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** A month's live budgets (F18). Small per month, so fetched whole. */
export function useBudgets(month: Month) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.budgets(userId, month),
    enabled: Boolean(userId),
    queryFn: () => ledger.listBudgets(month),
  })
}

/** Spending per month and category from the monthly totals (aggregates, never the ledger). */
export function useSpending(from: Month, to: Month) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.spending(userId, from, to),
    enabled: Boolean(userId),
    queryFn: () => ledger.listSpending(from, to),
  })
}

/** Spending on one Dhaka day (safe-to-spend's "today"). */
export function useDaySpending(day: DayKey) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.daySpending(userId, day),
    enabled: Boolean(userId),
    queryFn: () => ledger.daySpending(day),
  })
}

export function useRolloverDecisions(fromMonth: Month, enabled: boolean) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.rollovers(userId, fromMonth),
    enabled: Boolean(userId) && enabled,
    queryFn: () => ledger.listRolloverDecisions(fromMonth),
  })
}

/** Category refs for the core budget math: every expense category, archived included. */
export function expenseCategoryRefs(categories: Categories | undefined): BudgetCategoryRef[] {
  return (categories?.all ?? [])
    .filter((c) => c.kind === 'expense')
    .map((c) => ({ id: c.id, parentId: c.parentId, archived: c.archived }))
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

function useInvalidateBudgets() {
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.budgetsAll(userId) })
}

/** Sets budgets of one month in one write (sheet, copy last month, accepted suggestions). */
export function useSaveBudgets() {
  const ledger = useLedger()
  const invalidate = useInvalidateBudgets()

  return useMutation({
    mutationFn: ({ month, drafts }: { month: Month; drafts: BudgetDraft[] }) =>
      ledger.saveBudgets(month, drafts, new Date().toISOString()),
    onSettled: invalidate,
  })
}

/** Removes a budget with an Undo toast; Undo sets it again with the same amount. */
export function useDeleteBudget() {
  const ledger = useLedger()
  const invalidate = useInvalidateBudgets()
  const save = useSaveBudgets()
  const toast = useToast()

  const remove = useMutation({
    mutationFn: (budget: Budget) => ledger.deleteBudget(budget.id, new Date().toISOString()),
    onSuccess: (_deleted, budget) =>
      toast.show({
        message: 'Budget removed',
        actionLabel: 'Undo',
        onAction: () =>
          save.mutate(
            {
              month: budget.month,
              drafts: [
                {
                  id: budget.id,
                  categoryId: budget.categoryId,
                  amountBase: budget.amountBase,
                  source: budget.source,
                },
              ],
            },
            { onError: (error) => toast.show({ message: errorMessage(error) }) },
          ),
      }),
    onError: (error) => toast.show({ message: errorMessage(error) }),
    onSettled: invalidate,
  })

  return { remove: remove.mutateAsync, isPending: remove.isPending }
}

// ---------------------------------------------------------------------------
// Budgets screen view model
// ---------------------------------------------------------------------------

export type BudgetRowView = {
  key: BudgetKey
  budget: Budget
  name: string
  icon: string
  color: string
  /** "in Food" for a subcategory whose parent has no budget this month. */
  subtitle: string | null
  /** Shown nested under its parent's row. */
  nested: boolean
  progress: BudgetProgress
  spentLabel: string
  limitLabel: string
  /** "৳1,200.00 left" or "৳300.00 over". */
  remainingLabel: string
  rolloverLabel: string | null
  /** Set on a parent whose subcategory budgets add up to more than it (4.5). */
  overflowLabel: string | null
}

export type RolloverItem = {
  key: BudgetKey
  name: string
  /** Signed: positive leftover, negative overspend. */
  leftover: bigint
  leftoverLabel: string
  /** "Adds ৳2,300.00 to November" / "Takes ৳700.00 off November". */
  effectLabel: string
}

export type SuggestionView = BudgetSuggestion & {
  name: string
  icon: string
  color: string
  amountLabel: string
  basisLabel: string
}

function categoryName(category: Category | undefined) {
  return category?.name ?? 'Deleted category'
}

function basisLabel(months: number) {
  return `Based on ${months} ${months === 1 ? 'month' : 'months'}`
}

function toRow(
  budget: Budget,
  index: SpendingIndex,
  category: Category | undefined,
  extra: Pick<BudgetRowView, 'subtitle' | 'nested' | 'overflowLabel'>,
): BudgetRowView {
  const progress = budgetProgress(budgetLimit(budget), spentFor(index, budget.categoryId))
  return {
    key: budget.categoryId,
    budget,
    name: budget.categoryId === null ? 'Overall' : categoryName(category),
    icon: budget.categoryId === null ? 'wallet' : (category?.icon ?? 'circle-ellipsis'),
    color: category?.color ?? '',
    progress,
    spentLabel: formatBdt(progress.spent),
    limitLabel: formatBdt(progress.limit),
    remainingLabel:
      progress.remaining < 0n
        ? `${formatBdt(-progress.remaining)} over`
        : `${formatBdt(progress.remaining)} left`,
    rolloverLabel:
      budget.rolloverBase !== 0n ? `${formatSignedBdt(budget.rolloverBase)} carried over` : null,
    ...extra,
  }
}

/** Category budget rows in category order: parents, then their budgeted subcategories. */
function categoryRows(budgets: Budget[], index: SpendingIndex, categories: Categories) {
  const byCategory = new Map(budgets.flatMap((b) => (b.categoryId ? [[b.categoryId, b]] : [])))
  const rows: BudgetRowView[] = []
  const expense = categories.all.filter((c) => c.kind === 'expense')
  for (const parent of expense.filter((c) => !c.parentId)) {
    const parentBudget = byCategory.get(parent.id)
    const children = expense.filter((c) => c.parentId === parent.id)
    const childBudgets = children.flatMap((c) => {
      const b = byCategory.get(c.id)
      return b ? [{ category: c, budget: b }] : []
    })
    if (parentBudget) {
      const overflow = childBudgetOverflow(
        budgetLimit(parentBudget),
        childBudgets.map((c) => budgetLimit(c.budget)),
      )
      rows.push(
        toRow(parentBudget, index, parent, {
          subtitle: null,
          nested: false,
          overflowLabel:
            overflow > 0n
              ? `Subcategory budgets are ${formatBdt(overflow)} more than this budget`
              : null,
        }),
      )
    }
    for (const child of childBudgets) {
      rows.push(
        toRow(child.budget, index, child.category, {
          subtitle: parentBudget ? null : `in ${parent.name}`,
          nested: Boolean(parentBudget),
          overflowLabel: null,
        }),
      )
    }
  }
  // Budgets whose category is gone from the list (shouldn't happen; kept visible, not lost).
  const shown = new Set(rows.map((r) => r.budget.id))
  for (const budget of budgets) {
    if (budget.categoryId && !shown.has(budget.id)) {
      rows.push(
        toRow(budget, index, undefined, { subtitle: null, nested: false, overflowLabel: null }),
      )
    }
  }
  return rows
}

/** The overall row and category rows of a month's budgets, with budget vs actual (F25). */
export function budgetRowsFor(budgets: Budget[], index: SpendingIndex, categories: Categories) {
  const overallBudget = budgets.find((b) => b.categoryId === null)
  const overall = overallBudget
    ? toRow(overallBudget, index, undefined, { subtitle: null, nested: false, overflowLabel: null })
    : null
  return { overall, rows: categoryRows(budgets, index, categories) }
}

/**
 * Last month's leftovers still waiting for a carry-over choice (F21): only keys budgeted this
 * month and not decided yet.
 */
export function rolloverItems({
  month,
  prevBudgets,
  prevIndex,
  decisions,
  budgets,
  categories,
}: {
  month: Month
  prevBudgets: Budget[]
  prevIndex: SpendingIndex
  decisions: RolloverDecision[]
  budgets: Budget[]
  categories: Categories
}): RolloverItem[] {
  const budgeted = new Set(budgets.map((b) => keyId(b.categoryId)))
  const decided = new Set(decisions.map((d) => keyId(d.categoryId)))
  return prevBudgets.flatMap((b): RolloverItem[] => {
    const key = keyId(b.categoryId)
    if (decided.has(key) || !budgeted.has(key)) return []
    const leftover = rolloverLeftover(b, prevIndex)
    if (leftover === 0n) return []
    const amount = formatBdt(leftover < 0n ? -leftover : leftover)
    return [
      {
        key: b.categoryId,
        name: b.categoryId === null ? 'Overall' : categoryName(categories.byId.get(b.categoryId)),
        leftover,
        leftoverLabel: leftover > 0n ? `${amount} left` : `${amount} over`,
        effectLabel:
          leftover > 0n
            ? `Adds ${amount} to ${formatMonthLabel(month)}`
            : `Takes ${amount} off ${formatMonthLabel(month)}`,
      },
    ]
  })
}

/**
 * Everything the Budgets tab shows for the selected month (F18, F21, F22, F25): rows with budget
 * vs actual, the empty-month setup, the month-end rollover prompt and suggestions.
 */
export function useBudgetsScreen() {
  const { month } = useSelectedMonth()
  const today = useToday()
  const { randomBytes } = useServices()
  const toast = useToast()
  const prevMonth = shiftMonth(month, -1)
  const isCurrent = month === today.month

  const categories = useCategories()
  const budgets = useBudgets(month)
  const prevBudgets = useBudgets(prevMonth)
  const spending = useSpending(shiftMonth(month, -SUGGESTION_MAX_MONTHS), month)
  const offerRollover = isCurrent && (prevBudgets.data?.length ?? 0) > 0
  const decisions = useRolloverDecisions(prevMonth, offerRollover)
  const save = useSaveBudgets()
  const ledger = useLedger()
  const invalidate = useInvalidateBudgets()
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(() => new Set())
  const [showSuggestions, setShowSuggestions] = useState(false)

  const view = useMemo(() => {
    const cats = categories.data
    if (!cats || !budgets.data || !spending.data) return null
    const refs = expenseCategoryRefs(cats)
    const index = indexSpending(
      spending.data.filter((r) => r.month === month),
      refs,
    )
    const prevIndex = indexSpending(
      spending.data.filter((r) => r.month === prevMonth),
      refs,
    )
    const { overall, rows } = budgetRowsFor(budgets.data, index, cats)
    const topLevelLimit = rows
      .filter((r) => !cats.byId.get(r.key ?? '')?.parentId)
      .reduce((sum, r) => sum + r.progress.limit, 0n)

    const budgeted = new Set(budgets.data.map((b) => keyId(b.categoryId)))
    const suggestions: SuggestionView[] = suggestBudgets({
      month,
      history: spending.data,
      categories: refs,
    }).map((s) => {
      const category = s.categoryId ? cats.byId.get(s.categoryId) : undefined
      return {
        ...s,
        name: s.categoryId === null ? 'Overall' : categoryName(category),
        icon: s.categoryId === null ? 'wallet' : (category?.icon ?? 'circle-ellipsis'),
        color: category?.color ?? '',
        amountLabel: formatBdt(s.amountBase),
        basisLabel: basisLabel(s.months),
      }
    })

    // Last month's budgets that can still be set (their category is live).
    const copyable = (prevBudgets.data ?? []).filter(
      (b) =>
        b.categoryId === null ||
        (cats.byId.get(b.categoryId) && !cats.byId.get(b.categoryId)?.archived),
    )

    const rollover =
      offerRollover && decisions.data
        ? rolloverItems({
            month,
            prevBudgets: prevBudgets.data ?? [],
            prevIndex,
            decisions: decisions.data,
            budgets: budgets.data,
            categories: cats,
          })
        : []

    return {
      overall,
      rows,
      topLevelLimitLabel: topLevelLimit > 0n ? formatBdt(topLevelLimit) : null,
      isEmpty: budgets.data.length === 0,
      copyable,
      suggestions,
      /** Suggestions for keys without a budget this month that weren't ignored. */
      openSuggestions: suggestions.filter(
        (s) => !budgeted.has(keyId(s.categoryId)) && !ignored.has(keyId(s.categoryId)),
      ),
      rollover,
    }
  }, [
    categories.data,
    budgets.data,
    prevBudgets.data,
    spending.data,
    decisions.data,
    month,
    prevMonth,
    offerRollover,
    ignored,
  ])

  const draft = (
    categoryId: BudgetKey,
    amountBase: bigint,
    source: Budget['source'],
  ): BudgetDraft => ({
    id: uuidv7(randomBytes(10)),
    categoryId,
    amountBase,
    source,
  })

  const saveDrafts = (drafts: BudgetDraft[], message: string) =>
    save.mutate(
      { month, drafts },
      {
        onSuccess: () => toast.show({ message }),
        onError: (error) => toast.show({ message: errorMessage(error) }),
      },
    )

  const decide = useMutation({
    mutationFn: (choices: RolloverChoice[]) =>
      ledger.decideRollovers(prevMonth, choices, new Date().toISOString()),
    onError: (error) => toast.show({ message: errorMessage(error) }),
    onSettled: invalidate,
  })

  return {
    month,
    monthLabel: formatMonthLabel(month),
    prevMonthLabel: formatMonthLabel(prevMonth),
    isCurrent,
    view,
    isPending: categories.isPending || budgets.isPending || spending.isPending,
    isError: categories.isError || budgets.isError || spending.isError,
    refetch: () => void Promise.all([categories.refetch(), budgets.refetch(), spending.refetch()]),
    isSaving: save.isPending,

    copyLastMonth: () => {
      const items = view?.copyable ?? []
      if (items.length === 0) return
      saveDrafts(
        items.map((b) => draft(b.categoryId, b.amountBase, 'manual')),
        `Copied ${items.length} ${items.length === 1 ? 'budget' : 'budgets'} from ${formatMonthLabel(prevMonth)}`,
      )
    },

    suggestionsOpen: showSuggestions,
    openSuggestions: () => setShowSuggestions(true),
    closeSuggestions: () => setShowSuggestions(false),
    acceptSuggestion: (s: BudgetSuggestion) =>
      saveDrafts([draft(s.categoryId, s.amountBase, 'suggestion')], 'Budget set'),
    acceptAllSuggestions: () => {
      const items = view?.openSuggestions ?? []
      if (items.length === 0) return
      saveDrafts(
        items.map((s) => draft(s.categoryId, s.amountBase, 'suggestion')),
        `${items.length} ${items.length === 1 ? 'budget' : 'budgets'} set`,
      )
      setShowSuggestions(false)
    },
    ignoreSuggestion: (key: BudgetKey) => setIgnored((current) => new Set(current).add(keyId(key))),

    isDeciding: decide.isPending,
    /** Carry (or skip) each listed item; nothing rolls over without a choice (F21). */
    decideRollover: (key: BudgetKey, accepted: boolean) =>
      decide.mutate([{ categoryId: key, accepted }]),
    skipAllRollovers: () =>
      decide.mutate((view?.rollover ?? []).map((r) => ({ categoryId: r.key, accepted: false }))),
  }
}

export type BudgetsScreenModel = ReturnType<typeof useBudgetsScreen>
