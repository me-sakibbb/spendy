import {
  BASE_CURRENCY,
  budgetLimit,
  budgetProgress,
  daysInMonth,
  compareOtherLast,
  formatBdt,
  formatBdtWhole,
  formatSignedBdt,
  formatMonthLabel,
  formatMonthName,
  indexSpending,
  monthlyLimit,
  recurringOccurrencesInMonth,
  rolloverLeftover,
  shiftMonth,
  spentFor,
  suggestBudgets,
  SUGGESTION_MAX_MONTHS,
  toBase,
  uuidv7,
  type BudgetCategoryRef,
  type BudgetKey,
  type BudgetProgress,
  type BudgetSuggestion,
  type CategoryTotal,
  type DayKey,
  type EntryKind,
  type Month,
  type SpendingIndex,
} from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'

import type {
  Budget,
  BudgetDraft,
  BudgetItem,
  BudgetItemDraft,
  BudgetItemSource,
  Category,
  RolloverChoice,
  RolloverDecision,
} from '../../data/ledger'
import { useAppRouter, useSearchParam } from '../../lib/navigation'
import { queryKeys } from '../../lib/query-keys'
import { ROUTES } from '../../lib/routes'
import { useHaptics, useLedger, useServices } from '../../provider/services'
import { useAccounts, useRates } from '../accounts/hooks'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useCategories, type Categories } from '../categories/hooks'
import { useSelectedMonth, useToday, type Today } from '../month/hooks'
import { useRecurringRules } from '../recurring'
import { useToast } from '../toast/toast'

// Budgets use base amounts (system-design 3); the formatters live in core so reports share them.
export { formatBdt, formatBdtWhole, formatSignedBdt }

function keyId(key: BudgetKey) {
  return key ?? 'overall'
}

export type PaceTone = 'under' | 'on' | 'over'

/** Spending vs an even pace through the month, as a tone and label (Home hero, Budgets hero). */
export function paceOf(delta: bigint, limit: bigint): { tone: PaceTone; label: string } {
  // Within 1% of the limit reads as on pace; anything finer is noise.
  const band = limit / 100n
  if (delta > band) return { tone: 'under', label: `${formatBdtWhole(delta)} under pace` }
  if (delta < -band) return { tone: 'over', label: `${formatBdtWhole(-delta)} over pace` }
  return { tone: 'on', label: 'On pace' }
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

/** A month's live planned budget items plus synced recurring rule tombstones (F18). */
export function useBudgetItems(month: Month) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.budgetItems(userId, month),
    enabled: Boolean(userId),
    queryFn: () => ledger.listBudgetItems(month),
  })
}

/** Actual expense/income totals for a single month (used for income received-vs-planned). */
function useBudgetMonthTotals(month: Month) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.monthTotals(userId, month, month),
    enabled: Boolean(userId),
    queryFn: () => ledger.listMonthTotals(month, month),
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

/** Upserts planned budget items for one month (manual, recurring auto-sync, or suggestion). */
export function useSaveBudgetItems() {
  const ledger = useLedger()
  const invalidate = useInvalidateBudgets()

  return useMutation({
    mutationFn: ({ month, drafts }: { month: Month; drafts: BudgetItemDraft[] }) =>
      ledger.saveBudgetItems(month, drafts, new Date().toISOString()),
    onSettled: invalidate,
  })
}

/** Removes a planned budget item with an Undo toast; Undo restores the exact row. */
export function useDeleteBudgetItem() {
  const ledger = useLedger()
  const invalidate = useInvalidateBudgets()
  const save = useSaveBudgetItems()
  const toast = useToast()

  const remove = useMutation({
    mutationFn: (item: BudgetItem) => ledger.deleteBudgetItem(item.id, new Date().toISOString()),
    onSuccess: (_deleted, item) =>
      toast.show({
        message: 'Planned item removed',
        actionLabel: 'Undo',
        onAction: () =>
          save.mutate(
            {
              month: item.month,
              drafts: [
                {
                  id: item.id,
                  kind: item.kind,
                  categoryId: item.categoryId,
                  amountBase: item.amountBase,
                  note: item.note,
                  source: item.source,
                  recurringRuleId: item.recurringRuleId,
                  occurrenceCount: item.occurrenceCount,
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
  id: string
  key: BudgetKey
  budget: Budget | null
  name: string
  icon: string
  color: string
  /** "in Food" for a subcategory. */
  subtitle: string | null
  progress: BudgetProgress
  spentLabel: string
  limitLabel: string
  /** "৳1,200.00 left" or "৳300.00 over". */
  remainingLabel: string
  /** Whole taka for compact tiles: "৳1,200 left" / "৳300 over". */
  remainingShortLabel: string
  /** "৳3,800 of ৳5,000". */
  usageShortLabel: string
  rolloverLabel: string | null
  /** Set on a parent whose subcategory budgets add up to more than it (4.5). */
  overflowLabel: string | null
  items: BudgetItem[]
  itemCount: number
  /** Breakdown rows (budgeted subcategories + optional General) for rolled-up parent tiles. */
  children: BudgetRowView[]
}

export type IncomeBudgetRowView = {
  categoryId: string
  name: string
  icon: string
  color: string
  subtitle: string | null
  received: bigint
  planned: bigint
  percent: number
  /** "৳10,000 expected", "Plan met", or "৳2,000 above plan". */
  statusLabel: string
  /** "৳40,000 of ৳50,000". */
  usageShortLabel: string
  items: BudgetItem[]
  itemCount: number
}

export type PlannedItemView = {
  item: BudgetItem
  categoryName: string
  icon: string
  color: string
  amountLabel: string
  /** "Recurring · 4×" or "Suggested" or null. */
  badgeLabel: string | null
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

function buildBudgetRow({
  id,
  key,
  budget,
  name,
  icon,
  color,
  subtitle,
  limit,
  spent,
  rolloverBase,
  overflowLabel,
  items,
  children,
}: {
  id: string
  key: BudgetKey
  budget: Budget | null
  name: string
  icon: string
  color: string
  subtitle: string | null
  limit: bigint
  spent: bigint
  rolloverBase: bigint
  overflowLabel: string | null
  items: BudgetItem[]
  children: BudgetRowView[]
}): BudgetRowView {
  const progress = budgetProgress(limit, spent)
  return {
    id,
    key,
    budget,
    name,
    icon,
    color,
    progress,
    spentLabel: formatBdt(progress.spent),
    limitLabel: formatBdt(progress.limit),
    remainingLabel:
      progress.remaining < 0n
        ? `${formatBdt(-progress.remaining)} over`
        : `${formatBdt(progress.remaining)} left`,
    remainingShortLabel:
      progress.remaining < 0n
        ? `${formatBdtWhole(-progress.remaining)} over`
        : `${formatBdtWhole(progress.remaining)} left`,
    usageShortLabel: `${formatBdtWhole(progress.spent)} of ${formatBdtWhole(progress.limit)}`,
    rolloverLabel: rolloverBase !== 0n ? `${formatSignedBdt(rolloverBase)} carried over` : null,
    subtitle,
    overflowLabel,
    items,
    itemCount: items.length,
    children,
  }
}

function toRow(
  budget: Budget,
  index: SpendingIndex,
  category: Category | undefined,
  extra: Pick<BudgetRowView, 'subtitle' | 'overflowLabel' | 'items'> & {
    id?: string
    children?: BudgetRowView[]
  },
): BudgetRowView {
  return buildBudgetRow({
    id: extra.id ?? budget.categoryId ?? 'overall',
    key: budget.categoryId,
    budget,
    name: budget.categoryId === null ? 'Overall' : categoryName(category),
    icon: budget.categoryId === null ? 'wallet' : (category?.icon ?? 'circle-ellipsis'),
    color: category?.color ?? '',
    subtitle: extra.subtitle,
    limit: budgetLimit(budget),
    spent: spentFor(index, budget.categoryId),
    rolloverBase: budget.rolloverBase,
    overflowLabel: extra.overflowLabel,
    items: extra.items,
    children: extra.children ?? [],
  })
}

/**
 * Top-level category budget rows in category order. Budgeted subcategories roll up into their
 * parent tile (and expose `children` for inline expand/collapse).
 */
function categoryRows(
  budgets: Budget[],
  index: SpendingIndex,
  categories: Categories,
  itemsByCategory: ReadonlyMap<string, BudgetItem[]>,
) {
  const byCategory = new Map(budgets.flatMap((b) => (b.categoryId ? [[b.categoryId, b]] : [])))
  const rows: BudgetRowView[] = []
  const shown = new Set<string>()
  const expense = categories.all.filter((c) => c.kind === 'expense')

  for (const parent of expense.filter((c) => !c.parentId)) {
    const parentBudget = byCategory.get(parent.id)
    const children = expense.filter((c) => c.parentId === parent.id)
    const childBudgets = children.flatMap((c) => {
      const b = byCategory.get(c.id)
      return b ? [{ category: c, budget: b }] : []
    })

    if (!parentBudget && childBudgets.length === 0) continue

    if (parentBudget) shown.add(parentBudget.id)
    for (const child of childBudgets) shown.add(child.budget.id)

    if (childBudgets.length === 0 && parentBudget) {
      rows.push(
        toRow(parentBudget, index, parent, {
          id: parent.id,
          subtitle: null,
          overflowLabel: null,
          items: itemsByCategory.get(parent.id) ?? [],
        }),
      )
      continue
    }

    const subRows = childBudgets.map((child) =>
      toRow(child.budget, index, child.category, {
        id: child.category.id,
        subtitle: `in ${parent.name}`,
        overflowLabel: null,
        items: itemsByCategory.get(child.category.id) ?? [],
      }),
    )

    const parentDirectItems = itemsByCategory.get(parent.id) ?? []
    const breakdownChildren: BudgetRowView[] = []
    if (parentBudget) {
      const childrenSpent = children.reduce((sum, c) => sum + spentFor(index, c.id), 0n)
      const rawDirectSpent = spentFor(index, parent.id) - childrenSpent
      breakdownChildren.push(
        buildBudgetRow({
          id: `${parent.id}:direct`,
          key: parent.id,
          budget: parentBudget,
          name: 'General',
          icon: parent.icon,
          color: parent.color,
          subtitle: `in ${parent.name}`,
          limit: budgetLimit(parentBudget),
          spent: rawDirectSpent > 0n ? rawDirectSpent : 0n,
          rolloverBase: parentBudget.rolloverBase,
          overflowLabel: null,
          items: parentDirectItems,
          children: [],
        }),
      )
    }
    breakdownChildren.push(...subRows)

    const totalLimit =
      (parentBudget ? budgetLimit(parentBudget) : 0n) +
      childBudgets.reduce((sum, c) => sum + budgetLimit(c.budget), 0n)
    const totalRollover =
      (parentBudget?.rolloverBase ?? 0n) +
      childBudgets.reduce((sum, c) => sum + c.budget.rolloverBase, 0n)
    const combinedItems = [
      ...parentDirectItems,
      ...childBudgets.flatMap((c) => itemsByCategory.get(c.category.id) ?? []),
    ]

    rows.push(
      buildBudgetRow({
        id: parent.id,
        key: parent.id,
        budget: parentBudget ?? null,
        name: parent.name,
        icon: parent.icon,
        color: parent.color,
        subtitle: null,
        limit: totalLimit,
        spent: spentFor(index, parent.id),
        rolloverBase: totalRollover,
        overflowLabel: null,
        items: combinedItems,
        children: breakdownChildren,
      }),
    )
  }

  // Budgets whose category is gone from the list (shouldn't happen; kept visible, not lost).
  for (const budget of budgets) {
    if (budget.categoryId && !shown.has(budget.id)) {
      rows.push(
        toRow(budget, index, undefined, {
          id: budget.categoryId,
          subtitle: null,
          overflowLabel: null,
          items: itemsByCategory.get(budget.categoryId) ?? [],
        }),
      )
    }
  }
  return rows
}

/** The overall row and category rows of a month's budgets, with budget vs actual (F25). */
export function budgetRowsFor(
  budgets: Budget[],
  index: SpendingIndex,
  categories: Categories,
  itemsByCategory: ReadonlyMap<string, BudgetItem[]> = new Map(),
) {
  const overallBudget = budgets.find((b) => b.categoryId === null)
  const overall = overallBudget
    ? toRow(overallBudget, index, undefined, {
        subtitle: null,
        overflowLabel: null,
        items: [],
      })
    : null
  return { overall, rows: categoryRows(budgets, index, categories, itemsByCategory) }
}

/** Grouped planned income rows with actual received vs planned progress. */
function incomeRowsFor(
  items: readonly BudgetItem[],
  monthTotals: readonly CategoryTotal[],
  categories: Categories,
): IncomeBudgetRowView[] {
  const incomeItemsByCategory = new Map<string, BudgetItem[]>()
  for (const item of items) {
    if (item.kind !== 'income') continue
    const list = incomeItemsByCategory.get(item.categoryId)
    if (list) list.push(item)
    else incomeItemsByCategory.set(item.categoryId, [item])
  }
  if (incomeItemsByCategory.size === 0) return []

  const incomeTotals = new Map<string, bigint>()
  for (const row of monthTotals) {
    if (row.kind !== 'income') continue
    incomeTotals.set(row.categoryId, (incomeTotals.get(row.categoryId) ?? 0n) + row.totalBase)
  }

  const incomeCats = categories.all.filter((c) => c.kind === 'income')
  const rows: IncomeBudgetRowView[] = []

  const pushRow = (cat: Category | undefined, categoryId: string, subtitle: string | null) => {
    const catItems = incomeItemsByCategory.get(categoryId)
    if (!catItems || catItems.length === 0) return
    const planned = catItems.reduce((sum, i) => sum + i.amountBase, 0n)
    // Parent income category includes direct + subcategory receipts.
    const childIds = incomeCats.filter((c) => c.parentId === categoryId).map((c) => c.id)
    const received =
      (incomeTotals.get(categoryId) ?? 0n) +
      childIds.reduce((sum, cid) => sum + (incomeTotals.get(cid) ?? 0n), 0n)
    const progress = budgetProgress(planned, received)
    const diff = received - planned
    const statusLabel =
      diff > 0n
        ? `${formatBdtWhole(diff)} above plan`
        : diff === 0n
          ? 'Plan met'
          : `${formatBdtWhole(-diff)} expected`
    rows.push({
      categoryId,
      name: categoryName(cat),
      icon: cat?.icon ?? 'circle-ellipsis',
      color: cat?.color ?? '',
      subtitle,
      received,
      planned,
      percent: progress.percent,
      statusLabel,
      usageShortLabel: `${formatBdtWhole(received)} of ${formatBdtWhole(planned)}`,
      items: catItems,
      itemCount: catItems.length,
    })
  }

  for (const parent of incomeCats.filter((c) => !c.parentId)) {
    pushRow(parent, parent.id, null)
    for (const child of incomeCats.filter((c) => c.parentId === parent.id)) {
      pushRow(child, child.id, `in ${parent.name}`)
    }
  }
  const shown = new Set(rows.map((r) => r.categoryId))
  for (const categoryId of incomeItemsByCategory.keys()) {
    if (!shown.has(categoryId)) pushRow(undefined, categoryId, null)
  }
  return rows
}

function badgeLabelFor(item: BudgetItem): string | null {
  if (item.source === 'recurring') {
    return item.occurrenceCount && item.occurrenceCount > 1
      ? `Recurring · ${item.occurrenceCount}×`
      : 'Recurring'
  }
  if (item.source === 'suggestion') return 'Suggested'
  return null
}

function plannedItemsFor(items: readonly BudgetItem[], categories: Categories): PlannedItemView[] {
  return items.map((item) => {
    const category = categories.byId.get(item.categoryId)
    return {
      item,
      categoryName: categoryName(category),
      icon: category?.icon ?? 'circle-ellipsis',
      color: category?.color ?? '',
      amountLabel: `${item.kind === 'income' ? '+' : ''}${formatBdtWhole(item.amountBase)}`,
      badgeLabel: badgeLabelFor(item),
    }
  })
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

// ---------------------------------------------------------------------------
// Budgets view: month hero, unbudgeted spending, starter suggestions
// ---------------------------------------------------------------------------

export type BudgetHeroView = {
  /** "November budget". */
  title: string
  /** `categories`: no overall budget, so the top-level category budgets add up (as on Home). */
  source: 'overall' | 'categories'
  /** Total spent this month (BDT poisha). */
  spent: bigint
  /** Effective monthly budget limit (BDT poisha). */
  limit: bigint
  /** Left to spend, or the overspend when `over`; unsigned. */
  amount: bigint
  over: boolean
  percent: number
  /** Daily spending cap: remaining / daysLeft for current month, else limit / daysInMonth. */
  dailyCap: bigint
}

function budgetHeroFor({
  budgets,
  index,
  month,
  today,
}: {
  budgets: Budget[]
  index: SpendingIndex
  month: Month
  today: Today
}): BudgetHeroView | null {
  const limit = monthlyLimit(budgets)
  if (limit === null) return null
  const overall = budgets.find((b) => b.categoryId === null)
  const progress = budgetProgress(limit, index.total)
  const over = progress.remaining < 0n
  const current = month === today.month
  const dailyCap = current
    ? over
      ? 0n
      : progress.remaining / BigInt(Math.max(1, today.daysLeft))
    : limit / BigInt(Math.max(1, daysInMonth(month)))

  return {
    title: `${formatMonthName(month)} budget`,
    source: overall ? 'overall' : 'categories',
    spent: progress.spent,
    limit,
    amount: over ? -progress.remaining : progress.remaining,
    over,
    percent: progress.percent,
    dailyCap,
  }
}

export type UnbudgetedItem = {
  categoryId: string
  name: string
  icon: string
  color: string
  spentLabel: string
  /** "Suggested ৳5,000" (F22); null without enough history. */
  suggestionLabel: string | null
  suggestedAmount: bigint | null
}

/**
 * Top-level categories with spending this month that no budget covers, largest first. Spending
 * in subcategories that have their own budget is left out of the parent's amount.
 */
function unbudgetedFor({
  budgets,
  index,
  categories,
  suggestions,
}: {
  budgets: Budget[]
  index: SpendingIndex
  categories: Categories
  suggestions: readonly SuggestionView[]
}): UnbudgetedItem[] {
  const budgeted = new Set(budgets.flatMap((b) => (b.categoryId ? [b.categoryId] : [])))
  const expense = categories.all.filter((c) => c.kind === 'expense')
  const items: { item: UnbudgetedItem; amount: bigint }[] = []
  for (const parent of expense) {
    if (parent.parentId || parent.archived || budgeted.has(parent.id)) continue
    if (expense.some((c) => c.parentId === parent.id && budgeted.has(c.id))) continue
    const amount = spentFor(index, parent.id)
    if (amount <= 0n) continue
    const suggestion = suggestions.find((s) => s.categoryId === parent.id)
    items.push({
      amount,
      item: {
        categoryId: parent.id,
        name: parent.name,
        icon: parent.icon,
        color: parent.color,
        spentLabel: `${formatBdtWhole(amount)} spent`,
        suggestionLabel: suggestion ? `Suggested ${formatBdtWhole(suggestion.amountBase)}` : null,
        suggestedAmount: suggestion?.amountBase ?? null,
      },
    })
  }
  return items
    .sort(
      (a, b) =>
        compareOtherLast(a.item, b.item) ||
        (a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1),
    )
    .map((entry) => entry.item)
}

/** Suggestions shown inline while no category budget is set (top few; the sheet has all). */
const STARTER_SUGGESTIONS = 3

// ---------------------------------------------------------------------------
// Budgets tab: Budgets | Reports
// ---------------------------------------------------------------------------

export type BudgetsTabView = 'budgets' | 'reports'

export const BUDGETS_TAB_VIEWS: readonly { value: BudgetsTabView; label: string }[] = [
  { value: 'budgets', label: 'Budgets' },
  { value: 'reports', label: 'Reports' },
]

/**
 * Which view of the Budgets tab is shown. The URL (?view=reports) is the only
 * state, so Home and Settings can open each view directly and the view survives a reload.
 */
export function useBudgetsTab() {
  const router = useAppRouter()
  const haptics = useHaptics()
  const param = useSearchParam('view')
  const view: BudgetsTabView = param === 'reports' ? 'reports' : 'budgets'
  return {
    view,
    setView: (next: BudgetsTabView) => {
      if (next === view) return
      haptics.tap()
      router.replace(next === 'reports' ? ROUTES.reports : ROUTES.budgets)
    },
  }
}

/**
 * Everything the Budgets tab shows for the selected month (F18, F21, F22, F25): rows with budget
 * vs actual, the empty-month setup, the month-end rollover prompt and suggestions.
 */
export function useBudgetsScreen() {
  const { month } = useSelectedMonth({ allowFuture: true })
  const today = useToday()
  const { randomBytes } = useServices()
  const toast = useToast()
  const prevMonth = shiftMonth(month, -1)
  const isCurrent = month === today.month
  const suggestionAnchor = month > today.month ? today.month : month

  const categories = useCategories()
  const budgets = useBudgets(month)
  const prevBudgets = useBudgets(prevMonth)
  const budgetItems = useBudgetItems(month)
  const prevBudgetItems = useBudgetItems(prevMonth)
  const spending = useSpending(shiftMonth(suggestionAnchor, -SUGGESTION_MAX_MONTHS), month)
  const monthTotals = useBudgetMonthTotals(month)
  const recurringRules = useRecurringRules()
  const accounts = useAccounts()
  const rates = useRates()
  const offerRollover = isCurrent && (prevBudgets.data?.length ?? 0) > 0
  const decisions = useRolloverDecisions(prevMonth, offerRollover)
  const save = useSaveBudgets()
  const saveItems = useSaveBudgetItems()
  const ledger = useLedger()
  const invalidate = useInvalidateBudgets()
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(() => new Set())
  const [showSuggestions, setShowSuggestions] = useState(false)
  const syncedRecurringRef = useRef<string | null>(null)

  const hasBudget =
    (budgetItems.data?.items.some((item) => item.source !== 'recurring') ?? false) ||
    (budgets.data?.some((b) => b.categoryId === null) ?? false)

  // Auto-add active recurring rules (expenses & incomes) into current/future months once a budget exists.
  useEffect(() => {
    if (month < today.month) return
    if (!hasBudget) return
    const itemsData = budgetItems.data
    const rules = recurringRules.data?.items
    const cats = categories.data
    const accts = accounts.data
    if (!itemsData || !rules || !cats || !accts) return

    const synced = new Set(itemsData.syncedRecurringRuleIds)
    const missing = rules.filter((r) => !synced.has(r.id))
    if (missing.length === 0) return

    const needsRates = missing.some((r) => r.asset !== BASE_CURRENCY)
    if (needsRates && !rates.data) return

    const drafts: BudgetItemDraft[] = []
    for (const rule of missing) {
      const cat = cats.byId.get(rule.categoryId)
      if (!cat || cat.archived || cat.kind !== rule.kind) continue
      const occurrences = recurringOccurrencesInMonth(rule, month)
      if (occurrences <= 0) continue

      const acct = accts.find((a) => a.id === rule.accountId)
      const scale = acct?.scale ?? 2
      const unitBase =
        rule.asset === BASE_CURRENCY
          ? rule.amount
          : (toBase(rule.amount, rule.asset, scale, rates.data!) ?? 0n)
      const totalBase = unitBase * BigInt(occurrences)
      if (totalBase <= 0n) continue

      drafts.push({
        id: uuidv7(randomBytes(10)),
        kind: rule.kind,
        categoryId: rule.categoryId,
        amountBase: totalBase,
        note: rule.note,
        source: 'recurring',
        recurringRuleId: rule.id,
        occurrenceCount: occurrences,
      })
    }

    if (drafts.length === 0) return
    const signature = `${month}|${drafts.map((d) => d.recurringRuleId).join(',')}`
    if (syncedRecurringRef.current === signature) return
    syncedRecurringRef.current = signature

    saveItems.mutate({ month, drafts })
  }, [
    month,
    today.month,
    hasBudget,
    budgetItems.data,
    recurringRules.data,
    categories.data,
    accounts.data,
    rates.data,
    randomBytes,
    saveItems,
  ])

  const view = useMemo(() => {
    const cats = categories.data
    if (!cats || !budgets.data || !spending.data || !budgetItems.data) return null
    const items = budgetItems.data.items
    const refs = expenseCategoryRefs(cats)
    const index = indexSpending(
      spending.data.filter((r) => r.month === month),
      refs,
    )
    const prevIndex = indexSpending(
      spending.data.filter((r) => r.month === prevMonth),
      refs,
    )

    const itemsByCategory = new Map<string, BudgetItem[]>()
    let plannedIncome = 0n
    for (const item of items) {
      if (item.kind === 'income') plannedIncome += item.amountBase
      else {
        const list = itemsByCategory.get(item.categoryId)
        if (list) list.push(item)
        else itemsByCategory.set(item.categoryId, [item])
      }
    }

    const { rows } = budgetRowsFor(budgets.data, index, cats, itemsByCategory)
    const incomeRows = incomeRowsFor(items, monthTotals.data ?? [], cats)
    const plannedItems = plannedItemsFor(items, cats)
    const hero = budgetHeroFor({
      budgets: budgets.data,
      index,
      month,
      today,
    })

    const budgeted = new Set(budgets.data.map((b) => keyId(b.categoryId)))
    const suggestions: SuggestionView[] = suggestBudgets({
      month: suggestionAnchor,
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

    // Last month's non-recurring planned items (expense & income) whose category is still live.
    const copyableItems = (prevBudgetItems.data?.items ?? []).filter((item) => {
      if (item.source === 'recurring') return false
      const cat = cats.byId.get(item.categoryId)
      return Boolean(cat && !cat.archived && cat.kind === item.kind)
    })
    const prevOverall = (prevBudgets.data ?? []).find((b) => b.categoryId === null) ?? null
    const copyCount = copyableItems.length + (prevOverall ? 1 : 0)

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

    const openSuggestions = suggestions.filter(
      (s) => !budgeted.has(keyId(s.categoryId)) && !ignored.has(keyId(s.categoryId)),
    )
    const unbudgeted = unbudgetedFor({
      budgets: budgets.data,
      index,
      categories: cats,
      suggestions: openSuggestions,
    })
    const unbudgetedIds = new Set(unbudgeted.map((u) => u.categoryId))

    return {
      hero,
      rows,
      incomeRows,
      plannedItems,
      plannedIncome,
      unbudgeted,
      /** While no category budget is set: suggestions for categories not listed as unbudgeted. */
      starterSuggestions:
        rows.length === 0
          ? openSuggestions
              .filter((s) => s.categoryId !== null && !unbudgetedIds.has(s.categoryId))
              .slice(0, STARTER_SUGGESTIONS)
          : [],
      isEmpty: !hasBudget,
      copyCount,
      copyableItems,
      prevOverall,
      suggestions,
      /** Suggestions for keys without a budget this month that weren't ignored. */
      openSuggestions,
      rollover,
    }
  }, [
    categories.data,
    budgets.data,
    prevBudgets.data,
    budgetItems.data,
    prevBudgetItems.data,
    spending.data,
    monthTotals.data,
    decisions.data,
    month,
    prevMonth,
    suggestionAnchor,
    offerRollover,
    hasBudget,
    ignored,
    today,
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

  const itemDraft = (
    kind: EntryKind,
    categoryId: string,
    amountBase: bigint,
    note: string | null,
    source: BudgetItemSource,
  ): BudgetItemDraft => ({
    id: uuidv7(randomBytes(10)),
    kind,
    categoryId,
    amountBase,
    note,
    source,
  })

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
    isPending:
      categories.isPending || budgets.isPending || budgetItems.isPending || spending.isPending,
    isError: categories.isError || budgets.isError || budgetItems.isError || spending.isError,
    refetch: () =>
      void Promise.all([
        categories.refetch(),
        budgets.refetch(),
        budgetItems.refetch(),
        spending.refetch(),
        monthTotals.refetch(),
      ]),
    isSaving: save.isPending || saveItems.isPending,

    copyLastMonth: () => {
      if (!view || view.copyCount === 0) return
      const tasks: Promise<void>[] = []
      if (view.copyableItems.length > 0) {
        tasks.push(
          saveItems.mutateAsync({
            month,
            drafts: view.copyableItems.map((i) =>
              itemDraft(i.kind, i.categoryId, i.amountBase, i.note, 'manual'),
            ),
          }),
        )
      }
      if (view.prevOverall) {
        tasks.push(
          save.mutateAsync({
            month,
            drafts: [draft(null, view.prevOverall.amountBase, 'manual')],
          }),
        )
      }
      void Promise.all(tasks)
        .then(() =>
          toast.show({
            message: `Copied ${view.copyCount} ${view.copyCount === 1 ? 'item' : 'items'} from ${formatMonthLabel(prevMonth)}`,
          }),
        )
        .catch((error) => toast.show({ message: errorMessage(error) }))
    },

    suggestionsOpen: showSuggestions,
    openSuggestions: () => setShowSuggestions(true),
    closeSuggestions: () => setShowSuggestions(false),
    acceptSuggestion: (s: BudgetSuggestion) => {
      if (s.categoryId === null) {
        save.mutate(
          { month, drafts: [draft(null, s.amountBase, 'suggestion')] },
          {
            onSuccess: () => toast.show({ message: 'Overall budget set' }),
            onError: (error) => toast.show({ message: errorMessage(error) }),
          },
        )
      } else {
        saveItems.mutate(
          {
            month,
            drafts: [
              itemDraft('expense', s.categoryId, s.amountBase, 'Suggested budget', 'suggestion'),
            ],
          },
          {
            onSuccess: () => toast.show({ message: 'Budget set' }),
            onError: (error) => toast.show({ message: errorMessage(error) }),
          },
        )
      }
    },
    acceptAllSuggestions: () => {
      const items = view?.openSuggestions ?? []
      if (items.length === 0) return
      const overall = items.find((s) => s.categoryId === null)
      const catSuggestions = items.filter((s) => s.categoryId !== null)
      const tasks: Promise<void>[] = []
      if (overall) {
        tasks.push(
          save.mutateAsync({ month, drafts: [draft(null, overall.amountBase, 'suggestion')] }),
        )
      }
      if (catSuggestions.length > 0) {
        tasks.push(
          saveItems.mutateAsync({
            month,
            drafts: catSuggestions.map((s) =>
              itemDraft('expense', s.categoryId!, s.amountBase, 'Suggested budget', 'suggestion'),
            ),
          }),
        )
      }
      setShowSuggestions(false)
      void Promise.all(tasks)
        .then(() =>
          toast.show({
            message: `${items.length} ${items.length === 1 ? 'budget' : 'budgets'} set`,
          }),
        )
        .catch((error) => toast.show({ message: errorMessage(error) }))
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
