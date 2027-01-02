import {
  budgetLimit,
  buildInsightInput,
  cashFlowSeries,
  categoryBreakdown,
  compareOtherLast,
  comparisonTotals,
  comparisonWindow,
  dailySpendColor,
  dailySpendingGrid,
  daysInMonth,
  donutSlices,
  formatBdtCompact,
  formatBdtWhole,
  formatMonthLabel,
  formatMonthName,
  formatMonthShort,
  formatSignedBdtWhole,
  formatWeekdayShort,
  monthFlow,
  monthOfDate,
  monthlyLimit,
  percentChange,
  recordedNetWorthSeries,
  ruleInsight,
  shiftDay,
  shiftMonth,
  spendingPulse,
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
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'

import { useAppRouter } from '../../lib/navigation'
import { queryKeys } from '../../lib/query-keys'
import { ROUTES } from '../../lib/routes'
import { useHaptics, useLedger, useServices } from '../../provider/services'
import { useNetWorth } from '../accounts/hooks'
import { useActivityFilters } from '../activity/filters'
import { useSession } from '../auth/session'
import { useBudgetItems, useBudgets } from '../budgets/hooks'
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

/** Recorded daily net worth snapshots; only read when `enabled`. */
export function useNetWorthSnapshots(from: DayKey, to: DayKey, enabled: boolean) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.netWorthSnapshots(userId, from, to),
    enabled: Boolean(userId) && enabled,
    queryFn: () => ledger.listNetWorthSnapshots(from, to),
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
 * logged. `version` (day + the month's numbers) is part of the key, so a new day or write asks
 * again; the route auto-generates at most once per Dhaka day unless `refresh()` forces it.
 */
export function useReportInsight(month: Month, version: string, enabled: boolean) {
  const { apiUrl = '' } = useServices()
  const { session } = useSession()
  const cloudAi = useProfile().data?.cloud_ai_enabled ?? false
  const queryClient = useQueryClient()
  const queryKey = queryKeys.reportInsight(session?.user.id, month, version)
  const canRefresh = Boolean(session) && cloudAi && enabled

  const query = useQuery({
    queryKey,
    enabled: canRefresh,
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

  const mutation = useMutation({
    mutationFn: async (): Promise<InsightResponse> => {
      const response = await fetch(`${apiUrl}/api/ai/insight`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${session?.access_token ?? ''}`,
        },
        body: JSON.stringify({ month, force: true }),
      })
      if (!response.ok) return { status: 'unavailable' }
      return (await response.json()) as InsightResponse
    },
    onSuccess: (data) => {
      if (data.status === 'ok') {
        queryClient.setQueryData(queryKey, data)
      }
    },
  })

  return {
    ...query,
    canRefresh,
    refreshing: mutation.isPending,
    refresh: () => mutation.mutateAsync(),
  }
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
  canRefresh: boolean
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
  totalIncomeLabel: string
  totalSpendingLabel: string
  totalNetLabel: string
  totalNetPositive: boolean
  rangeRateLabel: string | null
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
  const rangeRate = series.savingsRateBp === null ? null : Math.round(series.savingsRateBp / 100)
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
    totalIncomeLabel: formatBdtWhole(series.totalIncome),
    totalSpendingLabel: formatBdtWhole(series.totalSpending),
    totalNetLabel: formatSignedBdtWhole(series.totalNet),
    totalNetPositive: series.totalNet >= 0n,
    rangeRateLabel:
      rangeRate === null ? null : rangeRate >= 0 ? `${rangeRate}% saved` : `${-rangeRate}% over`,
    averageLabel: formatSignedBdtWhole(series.averageNet),
    averagePositive: series.averageNet >= 0n,
    savedLabel: `Saved in ${series.savedMonths} of ${shown} ${shown === 1 ? 'month' : 'months'}`,
    isEmpty: series.max === 0n,
  }
}

export type PulseView = {
  dailyAvgLabel: string
  dailyAvgDelta: DeltaView | null
  projectedLabel: string | null
  projectedOverBudget: boolean
  projectedOverLabel: string | null
  peakDayLabel: string | null
  peakDayAmountLabel: string | null
  noSpendLabel: string
}

export type HeatmapCellView = {
  day: DayKey
  dayNumber: number
  level: 0 | 1 | 2 | 3 | 4
  color: string | null
  isOverBudget: boolean
  strongFill: boolean
  isFuture: boolean
  isToday: boolean
  selected: boolean
  a11yLabel: string
}

export type HeatmapView = {
  leadingBlanks: number
  cells: HeatmapCellView[]
  selected: {
    dateLabel: string
    amountLabel: string
    topCategoryName: string | null
  } | null
  peakWeekdayLabel: string | null
  highestDayLabel: string | null
  isEmpty: boolean
}

export type DailyChartMode = 'week' | 'month'

export const DAILY_CHART_MODES: readonly { value: DailyChartMode; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
]

export type DailyChartBar = {
  day: DayKey
  label: string
  dayNumberLabel: string
  heightPercent: number
  amountLabel: string
  color: string | null
  over: boolean
  isToday: boolean
  isFuture: boolean
  selected: boolean
  a11yLabel: string
}

export type DailyChartView = {
  mode: DailyChartMode
  totalLabel: string
  averageLabel: string
  referenceLabel: string | null
  referencePercent: number | null
  weekLabel: string | null
  canPrevWeek: boolean
  canNextWeek: boolean
  bars: DailyChartBar[]
  axisLabels: { index: number; label: string }[]
  selected: {
    dateLabel: string
    amountLabel: string
    topCategoryName: string | null
  } | null
  isEmpty: boolean
}

export type NetWorthRange = '30d' | '90d' | '180d'

export const NET_WORTH_RANGES: readonly { value: NetWorthRange; label: string }[] = [
  { value: '30d', label: '30D' },
  { value: '90d', label: '90D' },
  { value: '180d', label: '6M' },
]

export type NetWorthPointView = {
  day: DayKey
  label: string
  value: number
  valueLabel: string
  changeLabel: string | null
  changePositive: boolean
  selected: boolean
  a11yLabel: string
}

export type NetWorthGraphView = {
  range: NetWorthRange
  currentLabel: string
  changeLabel: string
  changePercentLabel: string | null
  changePositive: boolean
  minLabel: string
  maxLabel: string
  points: NetWorthPointView[]
  axisLabels: string[]
  activeIndex: number
  selected: {
    title: string
    valueLabel: string
    changeLabel: string | null
    changePositive: boolean
  } | null
  hasMissingRates: boolean
}

function shortDayLabel(day: DayKey, month: Month) {
  const num = Number(day.slice(8, 10))
  return `${num} ${formatMonthShort(month)}`
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

/** The Reports view of the Budgets tab (F23, F24, F26): one aggregates read feeds every section. */
export function useReportsScreen() {
  const router = useAppRouter()
  const ledger = useLedger()
  const haptics = useHaptics()
  const filters = useActivityFilters()
  const { month, label: monthLabel } = useSelectedMonth()
  const today = useToday()
  const categories = useCategories()
  const budgets = useBudgets(month)
  const budgetItems = useBudgetItems(month)
  const nw = useNetWorth()
  const totals = useMonthTotals(shiftMonth(month, -(HISTORY_MONTHS - 1)), month)
  const comparison = useComparison(month, today)
  const monthDays = useDayTotals(
    `${month}-01`,
    `${month}-${String(daysInMonth(month)).padStart(2, '0')}`,
    true,
  )

  const [kind, setKind] = useState<ReportKind>('expense')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [range, setRange] = useState<CashFlowRange>('6m')
  const [selectedBar, setSelectedBar] = useState<Month>(month)
  const [nwRange, setNwRange] = useState<NetWorthRange>('30d')
  const [selectedNwDay, setSelectedNwDay] = useState<DayKey | null>(null)
  const [selectedDay, setSelectedDay] = useState<DayKey | null>(null)
  const [dailyChartMode, setDailyChartMode] = useState<DailyChartMode>('month')
  const [weekIndex, setWeekIndex] = useState<number | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const nwEndDay: DayKey =
    month < today.month
      ? (`${month}-${String(daysInMonth(month)).padStart(2, '0')}` as DayKey)
      : today.day
  const nwCount = nwRange === '30d' ? 30 : nwRange === '90d' ? 90 : 180
  const nwStartDay = shiftDay(nwEndDay, -(nwCount - 1))
  const nwSnapshots = useNetWorthSnapshots(nwStartDay, nwEndDay, Boolean(nw.data))
  const lastLoggedSnapshotRef = useRef<string | null>(null)
  const refetchSnapshots = nwSnapshots.refetch

  useEffect(() => {
    if (!nw.data) return
    const key = `${today.day}:${nw.data.totalBase}`
    if (lastLoggedSnapshotRef.current === key) return
    lastLoggedSnapshotRef.current = key
    void ledger
      .upsertNetWorthSnapshot({
        day: today.day,
        totalBase: nw.data.totalBase,
        accountsBase: nw.data.accountsBase,
        receivablesBase: nw.data.receivablesBase,
        payablesBase: nw.data.payablesBase,
      })
      .then(() => {
        void refetchSnapshots()
      })
      .catch(() => {
        lastLoggedSnapshotRef.current = null
      })
  }, [ledger, nw.data, refetchSnapshots, today.day])

  // A new month starts every section from its default view.
  useEffect(() => {
    setSelectedBar(month)
    setSelectedNwDay(null)
    setSelectedDay(null)
    setWeekIndex(null)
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

  const version = base ? `${today.day}:${base.flow.income}:${base.flow.spending}` : ''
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
        generating: (!ai && insight.isFetching) || insight.refreshing,
        canRefresh: insight.canRefresh,
      },
    })
  }, [
    base,
    insight.data,
    insight.isFetching,
    insight.refreshing,
    insight.canRefresh,
    month,
    comparison.window,
  ])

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

  const pulse = useMemo((): PulseView | null => {
    if (!base) return null
    const overall = base.budgets.find((b) => b.categoryId === null)
    const overallLimit = overall ? budgetLimit(overall) : null
    const result = spendingPulse({
      month,
      today: today.day,
      flow: base.flow,
      previousFlow: base.previousFlow,
      hasPrevious: base.hasPrevious,
      days: monthDays.data ?? NO_DAYS,
      categories: base.categories.all.map((c) => ({ id: c.id, parentId: c.parentId })),
      overallBudgetLimit: overallLimit,
    })
    return {
      dailyAvgLabel: formatBdtWhole(result.dailyAverage),
      dailyAvgDelta:
        result.previousDailyAverage !== null
          ? deltaOf(result.dailyAverage, result.previousDailyAverage, false)
          : null,
      projectedLabel:
        result.projectedSpending !== null ? formatBdtWhole(result.projectedSpending) : null,
      projectedOverBudget: result.projectedOverBudget !== null && result.projectedOverBudget > 0n,
      projectedOverLabel:
        result.projectedOverBudget !== null && result.projectedOverBudget > 0n
          ? `At this pace, ~${formatBdtWhole(result.projectedOverBudget)} over your budget`
          : null,
      peakDayLabel: result.peakDay ? shortDayLabel(result.peakDay.day, month) : null,
      peakDayAmountLabel: result.peakDay ? formatBdtWhole(result.peakDay.amount) : null,
      noSpendLabel: comparison.window.partial
        ? `${result.noSpendDays} of ${result.elapsedDays} days`
        : `${result.noSpendDays} days`,
    }
  }, [base, month, today.day, monthDays.data, comparison.window.partial])

  const dailyGrid = useMemo(() => {
    if (!base) return null
    const refs = base.categories.all.map((c) => ({ id: c.id, parentId: c.parentId }))
    return dailySpendingGrid({
      month,
      today: today.day,
      days: monthDays.data ?? NO_DAYS,
      categories: refs,
    })
  }, [base, month, today.day, monthDays.data])

  const hasBudget =
    (budgetItems.data?.items.some((item) => item.source !== 'recurring') ?? false) ||
    (budgets.data?.some((b) => b.categoryId === null) ?? false)

  const dailyBudget = useMemo(() => {
    if (!base || !hasBudget) return null
    const monthBudget = monthlyLimit(base.budgets)
    return monthBudget !== null && monthBudget > 0n
      ? monthBudget / BigInt(daysInMonth(month))
      : null
  }, [base, hasBudget, month])

  const heatmap = useMemo((): HeatmapView | null => {
    if (!base || !dailyGrid) return null
    let highestCell = dailyGrid.cells[0] ?? null
    for (const c of dailyGrid.cells) {
      if (!highestCell || c.amount > highestCell.amount) highestCell = c
    }
    const activeDay =
      selectedDay ?? (highestCell && highestCell.amount > 0n ? highestCell.day : null)
    const activeCell = activeDay ? (dailyGrid.cells.find((c) => c.day === activeDay) ?? null) : null
    const nameOf = (id: string | null) =>
      id ? (base.categories.byId.get(id)?.name ?? 'Other') : null

    return {
      leadingBlanks: dailyGrid.leadingBlanks,
      cells: dailyGrid.cells.map((c) => {
        const tone = dailySpendColor({
          amount: c.amount,
          dailyBudget,
          maxAmount: dailyGrid.maxAmount,
          isFuture: c.isFuture,
        })
        return {
          day: c.day,
          dayNumber: c.dayNumber,
          level: c.level,
          color: tone.color,
          isOverBudget: tone.isOverBudget,
          strongFill: tone.strongFill,
          isFuture: c.isFuture,
          isToday: c.isToday,
          selected: c.day === activeDay,
          a11yLabel: `${shortDayLabel(c.day, month)}: ${formatBdtWhole(c.amount)}`,
        }
      }),
      selected: activeCell
        ? {
            dateLabel: `${formatWeekdayShort(activeCell.day)}, ${shortDayLabel(activeCell.day, month)}`,
            amountLabel: activeCell.amount > 0n ? formatBdtWhole(activeCell.amount) : 'No spending',
            topCategoryName: nameOf(activeCell.topCategoryId),
          }
        : null,
      peakWeekdayLabel: dailyGrid.peakWeekday
        ? `Busiest: ${dailyGrid.peakWeekday.weekday} (avg ${formatBdtWhole(dailyGrid.peakWeekday.average)})`
        : null,
      highestDayLabel:
        highestCell && highestCell.amount > 0n
          ? `Peak: ${shortDayLabel(highestCell.day, month)} (${formatBdtWhole(highestCell.amount)})`
          : null,
      isEmpty: dailyGrid.maxAmount === 0n,
    }
  }, [base, dailyBudget, dailyGrid, month, selectedDay])

  const weekChunks = useMemo(() => {
    if (!dailyGrid) return []
    const chunks: (typeof dailyGrid.cells)[] = []
    for (let i = 0; i < dailyGrid.cells.length; i += 7) {
      chunks.push(dailyGrid.cells.slice(i, i + 7))
    }
    return chunks
  }, [dailyGrid])

  const defaultWeekIndex = useMemo(() => {
    if (weekChunks.length === 0) return 0
    const todayIdx = weekChunks.findIndex((chunk) => chunk.some((c) => c.isToday))
    return todayIdx >= 0 ? todayIdx : weekChunks.length - 1
  }, [weekChunks])

  const activeWeekIndex =
    weekChunks.length === 0
      ? 0
      : Math.max(0, Math.min(weekIndex ?? defaultWeekIndex, weekChunks.length - 1))

  const dailyChart = useMemo((): DailyChartView | null => {
    if (!base || !dailyGrid) return null
    const shownCells =
      dailyChartMode === 'week' ? (weekChunks[activeWeekIndex] ?? []) : dailyGrid.cells
    const elapsedCells = shownCells.filter((c) => !c.isFuture)
    const total = shownCells.reduce((sum, c) => sum + c.amount, 0n)
    const divisor = BigInt(Math.max(1, elapsedCells.length))
    const avg = total / divisor

    const referenceAmount = dailyBudget ?? (total > 0n ? avg : null)
    const referenceLabel =
      dailyBudget !== null
        ? `Budget ${formatBdtCompact(dailyBudget)}/d`
        : referenceAmount !== null
          ? `Avg ${formatBdtCompact(referenceAmount)}/d`
          : null

    let maxCellAmt = 0n
    let highestShown = shownCells[0] ?? null
    for (const c of shownCells) {
      if (c.amount > maxCellAmt) maxCellAmt = c.amount
      if (!highestShown || c.amount > highestShown.amount) highestShown = c
    }
    const scaleMax =
      referenceAmount !== null && referenceAmount > maxCellAmt ? referenceAmount : maxCellAmt

    const activeDay =
      selectedDay && shownCells.some((c) => c.day === selectedDay)
        ? selectedDay
        : highestShown && highestShown.amount > 0n
          ? highestShown.day
          : null
    const activeCell = activeDay ? (shownCells.find((c) => c.day === activeDay) ?? null) : null
    const nameOf = (id: string | null) =>
      id ? (base.categories.byId.get(id)?.name ?? 'Other') : null

    const bars: DailyChartBar[] = shownCells.map((c) => {
      const tone = dailySpendColor({
        amount: c.amount,
        dailyBudget,
        maxAmount: dailyGrid.maxAmount,
        isFuture: c.isFuture,
      })
      return {
        day: c.day,
        label: formatWeekdayShort(c.day),
        dayNumberLabel: String(c.dayNumber),
        heightPercent: percentOf(c.amount, scaleMax),
        amountLabel: formatBdtWhole(c.amount),
        color: tone.color,
        over: tone.isOverBudget,
        isToday: c.isToday,
        isFuture: c.isFuture,
        selected: c.day === activeDay,
        a11yLabel: `${shortDayLabel(c.day, month)}: ${formatBdtWhole(c.amount)}`,
      }
    })

    const firstCell = shownCells[0]
    const lastCell = shownCells.at(-1)
    const weekLabel =
      dailyChartMode === 'week' && firstCell && lastCell
        ? `${formatMonthShort(month)} ${firstCell.dayNumber}–${lastCell.dayNumber}`
        : null

    const axisLabels =
      dailyChartMode === 'week'
        ? bars.map((b, index) => ({ index, label: b.label }))
        : [0, 7, 14, 21, Math.max(0, bars.length - 1)]
            .filter((idx, i, arr) => idx < bars.length && arr.indexOf(idx) === i)
            .map((index) => ({ index, label: bars[index]?.dayNumberLabel ?? '' }))

    return {
      mode: dailyChartMode,
      totalLabel: formatBdtWhole(total),
      averageLabel: `Avg ${formatBdtWhole(avg)} / day`,
      referenceLabel,
      referencePercent:
        referenceAmount !== null && scaleMax > 0n
          ? Math.min(100, percentOf(referenceAmount, scaleMax))
          : null,
      weekLabel,
      canPrevWeek: activeWeekIndex > 0,
      canNextWeek: activeWeekIndex < weekChunks.length - 1,
      bars,
      axisLabels,
      selected: activeCell
        ? {
            dateLabel: `${formatWeekdayShort(activeCell.day)}, ${shortDayLabel(activeCell.day, month)}`,
            amountLabel: activeCell.amount > 0n ? formatBdtWhole(activeCell.amount) : 'No spending',
            topCategoryName: nameOf(activeCell.topCategoryId),
          }
        : null,
      isEmpty: dailyGrid.maxAmount === 0n,
    }
  }, [base, dailyGrid, dailyChartMode, weekChunks, activeWeekIndex, month, selectedDay])

  const netWorth = useMemo((): NetWorthGraphView | null => {
    if (!nw.data || !nwSnapshots.data) return null
    const series = recordedNetWorthSeries(nwSnapshots.data)
    if (!series || series.points.length < 2) return null

    const activeIdx = selectedNwDay ? series.points.findIndex((p) => p.day === selectedNwDay) : -1
    const resolvedIdx = activeIdx >= 0 ? activeIdx : Math.max(0, series.points.length - 1)
    const activePoint = series.points[resolvedIdx] ?? series.points.at(-1)
    const changePct = series.changePercent !== null ? Math.round(series.changePercent) : null
    const formatShortDay = (d: DayKey) => shortDayLabel(d, monthOfDate(d))

    const labelCount = Math.min(4, series.points.length)
    const axisLabels = Array.from({ length: labelCount }, (_, i) => {
      const idx =
        labelCount === 1
          ? 0
          : Math.round((i / (labelCount - 1)) * Math.max(0, series.points.length - 1))
      const pt = series.points[idx]
      return pt ? formatShortDay(pt.day) : ''
    }).filter(Boolean)

    return {
      range: nwRange,
      currentLabel: formatBdtWhole(series.endValue),
      changeLabel: formatSignedBdtWhole(series.change),
      changePercentLabel: changePct !== null ? `${changePct > 0 ? '+' : ''}${changePct}%` : null,
      changePositive: series.change >= 0n,
      minLabel: formatBdtCompact(series.min),
      maxLabel: formatBdtCompact(series.max),
      points: series.points.map((p, idx) => ({
        day: p.day,
        label: formatShortDay(p.day),
        value: Number(p.value / 100n),
        valueLabel: formatBdtWhole(p.value),
        changeLabel: p.change !== null ? formatSignedBdtWhole(p.change) : null,
        changePositive: (p.change ?? 0n) >= 0n,
        selected: idx === resolvedIdx,
        a11yLabel: `${formatShortDay(p.day)}: ${formatBdtWhole(p.value)}`,
      })),
      axisLabels,
      activeIndex: resolvedIdx,
      selected: activePoint
        ? {
            title: `${formatWeekdayShort(activePoint.day)}, ${formatShortDay(activePoint.day)}`,
            valueLabel: formatBdtWhole(activePoint.value),
            changeLabel:
              activePoint.change !== null ? formatSignedBdtWhole(activePoint.change) : null,
            changePositive: (activePoint.change ?? 0n) >= 0n,
          }
        : null,
      hasMissingRates: nw.data.missingRates.length > 0,
    }
  }, [nw.data, nwSnapshots.data, nwRange, selectedNwDay])

  const refetchAll = () =>
    Promise.allSettled([
      totals.refetch(),
      categories.refetch(),
      budgets.refetch(),
      budgetItems.refetch(),
      comparison.refetch(),
      monthDays.refetch(),
      nw.refetch(),
      nwSnapshots.refetch(),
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

    pulse,
    dailyChart,
    setDailyChartMode: (next: DailyChartMode) => {
      haptics.tap()
      setDailyChartMode(next)
    },
    prevChartWeek: () => {
      haptics.tap()
      setWeekIndex(Math.max(0, activeWeekIndex - 1))
    },
    nextChartWeek: () => {
      haptics.tap()
      setWeekIndex(Math.min(weekChunks.length - 1, activeWeekIndex + 1))
    },
    heatmap,
    selectDay: (day: DayKey) => {
      haptics.tap()
      setSelectedDay(day)
    },
    netWorth,
    setNetWorthRange: (next: NetWorthRange) => {
      haptics.tap()
      setNwRange(next)
      setSelectedNwDay(null)
    },
    selectNetWorthDay: (day: DayKey) => {
      haptics.tap()
      setSelectedNwDay(day)
    },

    logExpense: () => router.push(ROUTES.add),

    refreshInsight: () => {
      if (!insight.canRefresh || insight.refreshing) return
      haptics.tap()
      void insight.refresh().then((res) => {
        if (res.status === 'ok') haptics.success()
      })
    },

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
