import {
  budgetLimit,
  budgetProgress,
  daysInMonth,
  childBudgetOverflow,
  compareOtherLast,
  formatBdt,
  formatBdtWhole,
  formatSignedBdt,
  formatMonthLabel,
  formatMonthName,
  indexSpending,
  monthlyLimit,
  monthPace,
  rolloverLeftover,
  shiftMonth,
  spentFor,
  suggestBudgets,
  SUGGESTION_MAX_MONTHS,
  uuidv7,
  type BudgetCategoryRef,
  type BudgetKey,
  type BudgetLevel,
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
import { useAppRouter, useSearchParam } from '../../lib/navigation'
import { queryKeys } from '../../lib/query-keys'
import { ROUTES } from '../../lib/routes'
import { useHaptics, useLedger, useServices } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useCategories, type Categories } from '../categories/hooks'
import { useSelectedMonth, useToday, type Today } from '../month/hooks'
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
  extra: Pick<BudgetRowView, 'subtitle' | 'overflowLabel'>,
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
    remainingShortLabel:
      progress.remaining < 0n
        ? `${formatBdtWhole(-progress.remaining)} over`
        : `${formatBdtWhole(progress.remaining)} left`,
    usageShortLabel: `${formatBdtWhole(progress.spent)} of ${formatBdtWhole(progress.limit)}`,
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
          subtitle: `in ${parent.name}`,
          overflowLabel: null,
        }),
      )
    }
  }
  // Budgets whose category is gone from the list (shouldn't happen; kept visible, not lost).
  const shown = new Set(rows.map((r) => r.budget.id))
  for (const budget of budgets) {
    if (budget.categoryId && !shown.has(budget.id)) {
      rows.push(toRow(budget, index, undefined, { subtitle: null, overflowLabel: null }))
    }
  }
  return rows
}

/** The overall row and category rows of a month's budgets, with budget vs actual (F25). */
export function budgetRowsFor(budgets: Budget[], index: SpendingIndex, categories: Categories) {
  const overallBudget = budgets.find((b) => b.categoryId === null)
  const overall = overallBudget
    ? toRow(overallBudget, index, undefined, { subtitle: null, overflowLabel: null })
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

// ---------------------------------------------------------------------------
// Budgets view: month hero, unbudgeted spending, starter suggestions
// ---------------------------------------------------------------------------

export type BudgetHeroView = {
  /** "November budget". */
  title: string
  /** `categories`: no overall budget, so the top-level category budgets add up (as on Home). */
  source: 'overall' | 'categories'
  /** Left to spend, or the overspend when `over`; unsigned. */
  amount: bigint
  over: boolean
  /** "of ৳20,000 · 27 days left". */
  limitLabel: string
  percent: number
  level: BudgetLevel
  /** Share of the month passed (current month), for the pace tick. */
  elapsedPercent: number | null
  pace: { tone: PaceTone; label: string } | null
  stats: { label: string; value: string }[]
  rolloverLabel: string | null
}

function budgetHeroFor({
  budgets,
  index,
  refs,
  month,
  today,
}: {
  budgets: Budget[]
  index: SpendingIndex
  refs: BudgetCategoryRef[]
  month: Month
  today: Today
}): BudgetHeroView | null {
  const limit = monthlyLimit(budgets, refs)
  if (limit === null) return null
  const overall = budgets.find((b) => b.categoryId === null)
  const progress = budgetProgress(limit, index.total)
  const over = progress.remaining < 0n
  const current = month === today.month
  const pace = current
    ? monthPace({
        limit,
        spent: progress.spent,
        daysInMonth: daysInMonth(month),
        daysLeft: today.daysLeft,
      })
    : null
  const daysLeft = `${today.daysLeft} ${today.daysLeft === 1 ? 'day' : 'days'} left`
  const usedPercent = limit > 0n ? Number((progress.spent * 100n) / limit) : 0
  const perDay = over ? 0n : progress.remaining / BigInt(Math.max(1, today.daysLeft))

  return {
    title: `${formatMonthName(month)} budget`,
    source: overall ? 'overall' : 'categories',
    amount: over ? -progress.remaining : progress.remaining,
    over,
    limitLabel: `of ${formatBdtWhole(limit)}${current ? ` · ${daysLeft}` : ''}`,
    percent: progress.percent,
    level: progress.level,
    elapsedPercent: pace?.elapsedPercent ?? null,
    pace: pace ? paceOf(pace.delta, limit) : null,
    stats: current
      ? [
          { label: 'Daily for the rest', value: `${formatBdtWhole(perDay)} a day` },
          { label: 'Spent so far', value: formatBdtWhole(progress.spent) },
        ]
      : [
          { label: 'Spent', value: formatBdtWhole(progress.spent) },
          { label: 'Budget used', value: `${usedPercent}%` },
        ],
    rolloverLabel:
      overall && overall.rolloverBase !== 0n
        ? `${formatSignedBdt(overall.rolloverBase)} carried over`
        : null,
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
    const covered = expense
      .filter((c) => c.parentId === parent.id && budgeted.has(c.id))
      .reduce((sum, c) => sum + spentFor(index, c.id), 0n)
    const amount = spentFor(index, parent.id) - covered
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

export type BudgetsTabView = 'budgets' | 'reports' | 'recurring'

export const BUDGETS_TAB_VIEWS: readonly { value: BudgetsTabView; label: string }[] = [
  { value: 'budgets', label: 'Budgets' },
  { value: 'reports', label: 'Reports' },
  { value: 'recurring', label: 'Recurring' },
]

/**
 * Which view of the Budgets tab is shown. The URL (?view=reports | ?view=recurring) is the only
 * state, so Home and Settings can open each view directly and the view survives a reload.
 */
export function useBudgetsTab() {
  const router = useAppRouter()
  const haptics = useHaptics()
  const param = useSearchParam('view')
  const view: BudgetsTabView =
    param === 'reports' ? 'reports' : param === 'recurring' ? 'recurring' : 'budgets'
  return {
    view,
    setView: (next: BudgetsTabView) => {
      if (next === view) return
      haptics.tap()
      router.replace(
        next === 'reports'
          ? ROUTES.reports
          : next === 'recurring'
            ? ROUTES.recurring
            : ROUTES.budgets,
      )
    },
  }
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
    const { rows } = budgetRowsFor(budgets.data, index, cats)
    const hero = budgetHeroFor({ budgets: budgets.data, index, refs, month, today })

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
      unbudgeted,
      /** While no category budget is set: suggestions for categories not listed as unbudgeted. */
      starterSuggestions:
        rows.length === 0
          ? openSuggestions
              .filter((s) => s.categoryId !== null && !unbudgetedIds.has(s.categoryId))
              .slice(0, STARTER_SUGGESTIONS)
          : [],
      isEmpty: budgets.data.length === 0,
      copyable,
      suggestions,
      /** Suggestions for keys without a budget this month that weren't ignored. */
      openSuggestions,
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
