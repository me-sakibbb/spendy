import {
  budgetLimit,
  buildInsightInput,
  cashFlowSeries,
  categoryBreakdown,
  compareOtherLast,
  comparisonTotals,
  comparisonWindow,
  donutSlices,
  formatBdtCompact,
  formatBdtWhole,
  formatMonthLabel,
  formatMonthName,
  formatMonthShort,
  formatSignedBdtWhole,
  monthFlow,
  percentChange,
  ruleInsight,
  shiftMonth,
  type BreakdownRow,
  type CategoryTotal,
  type ComparisonWindow,
  type DayKey,
  type DayTotal,
  type InsightResponse,
  type Month,
  type MonthFlow,
  type ReportKind,
} from '@spendy/core'
import type { DonutSegment } from '@spendy/ui'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { useAppRouter } from '../../lib/navigation'
import { queryKeys } from '../../lib/query-keys'
import { ROUTES } from '../../lib/routes'
import { useHaptics, useLedger, useServices } from '../../provider/services'
import { useActivityFilters } from '../activity/filters'
import { useSession } from '../auth/session'
import { useBudgets } from '../budgets/hooks'
import { useCategories, type Categories } from '../categories/hooks'
import { useSelectedMonth, useToday, type Today } from '../month/hooks'
import { useProfile } from '../profile/hooks'

/** Months read for the screen: the cash flow's longest range, which covers everything else. */
const HISTORY_MONTHS = 12
const DONUT_SLICES = 6
const BREAKDOWN_ROWS = 8
/** The donut's grouped "Other" slice: the neutral from CATEGORY_COLORS (category data). */
const OTHER_SLICE_COLOR = '#94A3B8'
const INSIGHT_STALE_MS = 5 * 60_000
/** Stable empty day list, so memoized views don't recompute every render. */
const NO_DAYS: DayTotal[] = []

// ---------------------------------------------------------------------------
// Queries (aggregates only, never the ledger: system-design 4.8)
// ---------------------------------------------------------------------------

/** Spending and income per month and category, `from` through `to`. */
export function useMonthTotals(from: Month, to: Month) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.monthTotals(userId, from, to),
    enabled: Boolean(userId),
    queryFn: () => ledger.listMonthTotals(from, to),
    placeholderData: keepPreviousData,
  })
}

/** Spending and income per day and category; only read when `enabled`. */
export function useDayTotals(from: DayKey, to: DayKey, enabled: boolean) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.dayTotals(userId, from, to),
    enabled: Boolean(userId) && enabled,
    queryFn: () => ledger.listDayTotals(from, to),
  })
}

/** The month's comparison window and, while it's in progress, the same days of last month. */
function useComparison(month: Month, today: Today) {
  const window = useMemo(() => comparisonWindow(month, today.day), [month, today.day])
  const days = useDayTotals(
    window.partial ? window.previousFrom : today.day,
    window.partial ? window.previousTo : today.day,
    window.partial,
  )
  return {
    window,
    days: window.partial ? days.data : NO_DAYS,
    isError: window.partial && days.isError,
    refetch: () => days.refetch(),
  }
}

/**
 * The cloud AI insight for a month (F23). Skipped when cloud AI is off (T7) or there's nothing
 * logged. `version` (the month's numbers) is part of the key, so a write asks again; the route
 * decides whether that needs a new generation or the cached one will do.
 */
export function useReportInsight(month: Month, version: string, enabled: boolean) {
  const { apiUrl = '' } = useServices()
  const { session } = useSession()
  const cloudAi = useProfile().data?.cloud_ai_enabled ?? false

  return useQuery({
    queryKey: queryKeys.reportInsight(session?.user.id, month, version),
    enabled: Boolean(session) && cloudAi && enabled,
    staleTime: INSIGHT_STALE_MS,
    retry: false,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<InsightResponse> => {
      const response = await fetch(`${apiUrl}/api/ai/insight`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${session?.access_token ?? ''}`,
        },
        body: JSON.stringify({ month }),
      })
      if (!response.ok) return { status: 'unavailable' }
      return (await response.json()) as InsightResponse
    },
  })
}

// ---------------------------------------------------------------------------
// View models
// ---------------------------------------------------------------------------

export type DeltaTone = 'good' | 'bad' | 'neutral'

/**
 * What the month's headline number is: savings, an overspend (spent more than earned), or
 * plain spending when no income is logged (no income isn't an overspend, just unknown).
 */
export type MonthHeadline = 'saved' | 'overspent' | 'spent'

export const HEADLINE_TITLES: Record<MonthHeadline, string> = {
  saved: 'Saved',
  overspent: 'Overspent',
  spent: 'Spent',
}

/** The headline and its unsigned amount. */
function headlineOf(flow: MonthFlow): { headline: MonthHeadline; amount: bigint } {
  if (flow.income === 0n) return { headline: 'spent', amount: flow.spending }
  return flow.savings < 0n
    ? { headline: 'overspent', amount: -flow.savings }
    : { headline: 'saved', amount: flow.savings }
}

export type DeltaView = {
  /** "12%", or "New" when there was nothing to compare with. */
  label: string
  direction: 'up' | 'down' | 'flat'
  tone: DeltaTone
  a11yLabel: string
}

/** A change vs the comparison period. `upIsGood` is true for income, false for spending. */
function deltaOf(current: bigint, previous: bigint, upIsGood: boolean): DeltaView | null {
  if (current === 0n && previous === 0n) return null
  const change = percentChange(current, previous)
  if (change === null) {
    return { label: 'New', direction: 'up', tone: 'neutral', a11yLabel: 'new this period' }
  }
  const rounded = Math.round(Math.abs(change))
  if (rounded === 0) {
    return { label: '0%', direction: 'flat', tone: 'neutral', a11yLabel: 'unchanged' }
  }
  const up = change > 0
  return {
    label: `${rounded}%`,
    direction: up ? 'up' : 'down',
    tone: up === upIsGood ? 'good' : 'bad',
    a11yLabel: `${up ? 'up' : 'down'} ${rounded}%`,
  }
}

function comparisonLabel(window: ComparisonWindow) {
  const previous = formatMonthShort(window.previousMonth)
  return window.partial
    ? `vs ${previous} 1–${window.day}`
    : `vs ${formatMonthName(window.previousMonth)}`
}

export type InsightView = {
  text: string
  source: 'ai' | 'rules'
  /** The AI insight is being written; the rule text shows meanwhile. */
  generating: boolean
}

export type SummaryView = {
  monthName: string
  isEmpty: boolean
  headline: MonthHeadline
  /** The headline's amount, unsigned. */
  amount: bigint
  /** "31% of income saved"; null without income. */
  rateLabel: string | null
  /** 0-100 for the rate meter; null without income. */
  ratePercent: number | null
  incomeLabel: string
  spendingLabel: string
  incomeDelta: DeltaView | null
  spendingDelta: DeltaView | null
  /** "vs Oct 1–3" or "vs October"; null without anything to compare. */
  comparisonLabel: string | null
  /** "Day 3 of 30" while the month is in progress. */
  progressLabel: string | null
  insight: InsightView
}

function summaryView({
  month,
  flow,
  previous,
  window,
  insight,
}: {
  month: Month
  flow: MonthFlow
  previous: MonthFlow
  window: ComparisonWindow
  insight: InsightView
}): SummaryView {
  const hasPrevious = previous.income !== 0n || previous.spending !== 0n
  const rate = flow.savingsRateBp === null ? null : Math.round(flow.savingsRateBp / 100)
  return {
    monthName: formatMonthName(month),
    isEmpty: flow.income === 0n && flow.spending === 0n,
    ...headlineOf(flow),
    rateLabel:
      rate === null ? null : rate >= 0 ? `${rate}% of income saved` : `${-rate}% over income`,
    ratePercent: rate === null ? null : Math.max(0, Math.min(100, rate)),
    incomeLabel: formatBdtWhole(flow.income),
    spendingLabel: formatBdtWhole(flow.spending),
    incomeDelta: hasPrevious ? deltaOf(flow.income, previous.income, true) : null,
    spendingDelta: hasPrevious ? deltaOf(flow.spending, previous.spending, false) : null,
    comparisonLabel: hasPrevious ? comparisonLabel(window) : null,
    progressLabel: window.partial ? `Day ${window.day} of ${window.daysInMonth}` : null,
    insight,
  }
}

export type BreakdownChildView = {
  key: string
  name: string
  amountLabel: string
  /** Share of the parent, 0-100 (display). */
  sharePercent: number
  shareLabel: string
  categoryId: string
}

export type BreakdownRowView = {
  key: string
  categoryId: string
  name: string
  icon: string
  color: string
  amountLabel: string
  sharePercent: number
  shareLabel: string
  delta: { label: string; tone: DeltaTone } | null
  children: BreakdownChildView[]
  expanded: boolean
  a11yLabel: string
}

export type BreakdownView = {
  kind: ReportKind
  isEmpty: boolean
  totalLabel: string
  countLabel: string
  slices: DonutSegment[]
  donutLabel: string
  rows: BreakdownRowView[]
  /** Rows beyond the first few, shown with "Show all". */
  hiddenCount: number
  /** "vs Oct 1–3" for the deltas; null without history. */
  comparisonLabel: string | null
}

function sharePercent(bp: number) {
  return Math.round(bp / 10) / 10
}

function shareLabel(bp: number) {
  const percent = bp / 100
  return percent > 0 && percent < 1 ? '<1%' : `${Math.round(percent)}%`
}

function rowDelta(row: BreakdownRow, kind: ReportKind) {
  if (row.previous === 0n) return { label: 'New', tone: 'neutral' as const }
  const delta = row.amount - row.previous
  if (delta === 0n) return null
  const upIsGood = kind === 'income'
  return {
    label: formatSignedBdtWhole(delta),
    tone: delta > 0n === upIsGood ? ('good' as const) : ('bad' as const),
  }
}

function breakdownView({
  totals,
  previous,
  month,
  window,
  hasPrevious,
  categories,
  kind,
  expandedId,
  showAll,
}: {
  totals: CategoryTotal[]
  previous: CategoryTotal[]
  month: Month
  window: ComparisonWindow
  hasPrevious: boolean
  categories: Categories
  kind: ReportKind
  expandedId: string | null
  showAll: boolean
}): BreakdownView {
  const refs = categories.all.map((c) => ({ id: c.id, parentId: c.parentId }))
  const result = categoryBreakdown({ totals, month, previous, categories: refs, kind })
  const nameOf = (id: string) => categories.byId.get(id)?.name ?? 'Deleted category'

  const rows = result.rows
    .map((row): BreakdownRowView => {
      const category = categories.byId.get(row.categoryId)
      const name = nameOf(row.categoryId)
      const children = row.children
        .map((child) => ({
          key: `${child.categoryId}:${child.own ? 'own' : 'sub'}`,
          name: child.own ? `${name} (general)` : nameOf(child.categoryId),
          amountLabel: formatBdtWhole(child.amount),
          sharePercent: sharePercent(child.shareBp),
          shareLabel: shareLabel(child.shareBp),
          categoryId: child.categoryId,
        }))
        .sort((a, b) => compareOtherLast(a, b))
      return {
        key: row.categoryId,
        categoryId: row.categoryId,
        name,
        icon: category?.icon ?? 'circle-ellipsis',
        color: category?.color ?? OTHER_SLICE_COLOR,
        amountLabel: formatBdtWhole(row.amount),
        sharePercent: sharePercent(row.shareBp),
        shareLabel: shareLabel(row.shareBp),
        delta: hasPrevious ? rowDelta(row, kind) : null,
        children,
        expanded: expandedId === row.categoryId,
        a11yLabel: `${name}: ${formatBdtWhole(row.amount)}, ${shareLabel(row.shareBp)}`,
      }
    })
    .sort((a, b) =>
      compareOtherLast(
        { name: a.name, systemKey: categories.byId.get(a.categoryId)?.systemKey },
        { name: b.name, systemKey: categories.byId.get(b.categoryId)?.systemKey },
      ),
    )

  const slices = donutSlices(result.rows, DONUT_SLICES).map((slice) => ({
    key: slice.categoryId ?? 'other',
    value: slice.shareBp,
    color: slice.categoryId
      ? (categories.byId.get(slice.categoryId)?.color ?? OTHER_SLICE_COLOR)
      : OTHER_SLICE_COLOR,
  }))
  const kindLabel = kind === 'expense' ? 'Spending' : 'Income'
  const count = rows.length

  return {
    kind,
    isEmpty: count === 0,
    totalLabel: formatBdtWhole(result.total),
    countLabel: `${count} ${count === 1 ? 'category' : 'categories'}`,
    slices,
    donutLabel: `${kindLabel} by category: ${rows
      .slice(0, DONUT_SLICES)
      .map((r) => `${r.name} ${r.shareLabel}`)
      .join(', ')}`,
    rows: showAll ? rows : rows.slice(0, BREAKDOWN_ROWS),
    hiddenCount: showAll ? 0 : Math.max(0, count - BREAKDOWN_ROWS),
    comparisonLabel: hasPrevious ? comparisonLabel(window) : null,
  }
}

export type CashFlowRange = '6m' | '12m'

export const CASH_FLOW_RANGES: readonly { value: CashFlowRange; label: string }[] = [
  { value: '6m', label: '6M' },
  { value: '12m', label: '12M' },
]

export type CashFlowBar = {
  month: Month
  label: string
  /** Bar heights as a share of the chart, 0-100. */
  incomePercent: number
  spendingPercent: number
  /** Spent more than came in. */
  over: boolean
  selected: boolean
  a11yLabel: string
}

export type CashFlowView = {
  range: CashFlowRange
  bars: CashFlowBar[]
  /** Chart scale label for the top gridline, e.g. "৳40k". */
  maxLabel: string
  selected: {
    title: string
    incomeLabel: string
    spendingLabel: string
    netLabel: string
    netPositive: boolean
  } | null
  averageLabel: string
  averagePositive: boolean
  savedLabel: string
  isEmpty: boolean
}

function percentOf(value: bigint, max: bigint) {
  return max > 0n ? Number((value * 1000n) / max) / 10 : 0
}

function cashFlowView({
  totals,
  month,
  range,
  selectedMonth,
}: {
  totals: CategoryTotal[]
  month: Month
  range: CashFlowRange
  selectedMonth: Month
}): CashFlowView {
  const series = cashFlowSeries(totals, month, range === '6m' ? 6 : 12)
  const bars = series.points.map((p) => ({
    month: p.month,
    label: formatMonthShort(p.month),
    incomePercent: percentOf(p.income, series.max),
    spendingPercent: percentOf(p.spending, series.max),
    over: p.spending > p.income,
    selected: p.month === selectedMonth,
    a11yLabel: `${formatMonthLabel(p.month)}: in ${formatBdtWhole(p.income)}, out ${formatBdtWhole(p.spending)}`,
  }))
  const point = series.points.find((p) => p.month === selectedMonth) ?? series.points.at(-1)
  const shown = series.points.length
  return {
    range,
    bars,
    maxLabel: formatBdtCompact(series.max),
    selected: point
      ? {
          title: formatMonthLabel(point.month),
          incomeLabel: formatBdtWhole(point.income),
          spendingLabel: formatBdtWhole(point.spending),
          netLabel: formatSignedBdtWhole(point.net),
          netPositive: point.net >= 0n,
        }
      : null,
    averageLabel: formatSignedBdtWhole(series.averageNet),
    averagePositive: series.averageNet >= 0n,
    savedLabel: `Saved in ${series.savedMonths} of ${shown} ${shown === 1 ? 'month' : 'months'}`,
    isEmpty: series.max === 0n,
  }
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

/** The Reports view of the Budgets tab (F23, F24, F26): one aggregates read feeds every section. */
export function useReportsScreen() {
  const router = useAppRouter()
  const haptics = useHaptics()
  const filters = useActivityFilters()
  const { month, label: monthLabel } = useSelectedMonth()
  const today = useToday()
  const categories = useCategories()
  const budgets = useBudgets(month)
  const totals = useMonthTotals(shiftMonth(month, -(HISTORY_MONTHS - 1)), month)
  const comparison = useComparison(month, today)

  const [kind, setKind] = useState<ReportKind>('expense')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [range, setRange] = useState<CashFlowRange>('6m')
  const [selectedBar, setSelectedBar] = useState<Month>(month)
  const [refreshing, setRefreshing] = useState(false)

  // A new month starts every section from its default view.
  useEffect(() => {
    setSelectedBar(month)
    setExpandedId(null)
    setShowAll(false)
  }, [month])

  const base = useMemo(() => {
    if (!totals.data || !categories.data || !budgets.data || !comparison.days) return null
    const previous = comparisonTotals(comparison.window, totals.data, comparison.days)
    const flow = monthFlow(totals.data, month)
    const previousFlow = monthFlow(previous, comparison.window.previousMonth)
    const input = buildInsightInput({
      month,
      today: today.day,
      totals: totals.data,
      days: comparison.days,
      categories: categories.data.all,
      budgets: budgets.data.map((b) => ({ categoryId: b.categoryId, limit: budgetLimit(b) })),
    })
    return {
      totals: totals.data,
      categories: categories.data,
      budgets: budgets.data,
      previous,
      flow,
      previousFlow,
      hasPrevious: previousFlow.income !== 0n || previousFlow.spending !== 0n,
      ruleText: ruleInsight(input),
    }
  }, [
    totals.data,
    categories.data,
    budgets.data,
    comparison.days,
    comparison.window,
    month,
    today.day,
  ])

  const version = base ? `${base.flow.income}:${base.flow.spending}` : ''
  const insight = useReportInsight(
    month,
    version,
    Boolean(base) && (base?.flow.income !== 0n || base?.flow.spending !== 0n),
  )

  const summary = useMemo((): SummaryView | null => {
    if (!base) return null
    const ai = insight.data?.status === 'ok' ? insight.data.text : null
    return summaryView({
      month,
      flow: base.flow,
      previous: base.previousFlow,
      window: comparison.window,
      insight: {
        text: ai ?? base.ruleText,
        source: ai ? 'ai' : 'rules',
        generating: !ai && insight.isFetching,
      },
    })
  }, [base, insight.data, insight.isFetching, month, comparison.window])

  const breakdown = useMemo(
    () =>
      base
        ? breakdownView({
            totals: base.totals,
            previous: base.previous,
            month,
            window: comparison.window,
            hasPrevious: base.hasPrevious,
            categories: base.categories,
            kind,
            expandedId,
            showAll,
          })
        : null,
    [base, month, comparison.window, kind, expandedId, showAll],
  )

  const cashFlow = useMemo(
    () =>
      base ? cashFlowView({ totals: base.totals, month, range, selectedMonth: selectedBar }) : null,
    [base, month, range, selectedBar],
  )

  const refetchAll = () =>
    Promise.allSettled([
      totals.refetch(),
      categories.refetch(),
      budgets.refetch(),
      comparison.refetch(),
      insight.refetch(),
    ])

  return {
    monthLabel,
    isPending: !base && !(totals.isError || categories.isError || budgets.isError),
    isError: totals.isError || categories.isError || budgets.isError || comparison.isError,
    retry: () => void refetchAll(),

    summary,
    breakdown,
    setKind: (next: ReportKind) => {
      haptics.tap()
      setKind(next)
      setExpandedId(null)
      setShowAll(false)
    },
    toggleExpanded: (categoryId: string) => {
      haptics.tap()
      setExpandedId((current) => (current === categoryId ? null : categoryId))
    },
    showAllCategories: () => setShowAll(true),
    /** Activity for one category (subcategories included) in the selected month (F24 drill-down). */
    openCategory: (categoryId: string) => {
      haptics.tap()
      filters.reset()
      filters.set('search', '')
      filters.set('kinds', [kind])
      filters.set('categoryIds', [categoryId])
      router.push(ROUTES.activity)
    },

    cashFlow,
    setRange: (next: CashFlowRange) => {
      haptics.tap()
      setRange(next)
    },
    selectBar: (barMonth: Month) => {
      haptics.tap()
      setSelectedBar(barMonth)
    },

    logExpense: () => router.push(ROUTES.add),

    refreshing,
    refresh: () => {
      setRefreshing(true)
      void refetchAll().then(() => {
        setRefreshing(false)
        haptics.success()
      })
    },
  }
}

export type ReportsScreenModel = ReturnType<typeof useReportsScreen>

// ---------------------------------------------------------------------------
// Home tile
// ---------------------------------------------------------------------------

export type MonthSummaryTileView = {
  headline: MonthHeadline
  amountLabel: string
  rateLabel: string | null
  /** Spending as a share of income for the mini bar, 0-100; null without income. */
  spentOfIncomePercent: number | null
  isEmpty: boolean
}

/** This month at a glance for Home's tile (F23), from the same aggregates as Reports. */
export function useMonthSummaryTile() {
  const today = useToday()
  const totals = useMonthTotals(today.month, today.month)

  const data = useMemo((): MonthSummaryTileView | null => {
    if (!totals.data) return null
    const flow = monthFlow(totals.data, today.month)
    const rate = flow.savingsRateBp === null ? null : Math.round(flow.savingsRateBp / 100)
    return {
      headline: headlineOf(flow).headline,
      amountLabel: formatBdtWhole(headlineOf(flow).amount),
      rateLabel: rate === null ? null : rate >= 0 ? `${rate}% saved` : 'Over income',
      spentOfIncomePercent:
        flow.income > 0n ? Math.min(100, percentOf(flow.spending, flow.income)) : null,
      isEmpty: flow.income === 0n && flow.spending === 0n,
    }
  }, [totals.data, today.month])

  return { data, isError: totals.isError, refetch: () => totals.refetch() }
}
