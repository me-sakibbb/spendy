import { View } from 'react-native'

import { CategoryBreakdown } from './breakdown'
import { CashFlow } from './cash-flow'
import { DailyBarChart } from './daily-bar-chart'
import { DailyHeatmap } from './daily-heatmap'
import type { ReportsScreenModel } from './hooks'
import { NetWorthChart } from './net-worth-chart'
import { PulseCard } from './pulse-card'
import { SummaryHero } from './summary-hero'

/**
 * Reports (F23, F24, F26, F38/F40): the Budgets tab's second view, on the shared selected month.
 * Budget vs actual (F25) is the Budgets view itself. The tab owns the screen and its model
 * (useReportsScreen) so pull-to-refresh works.
 */
export function ReportsView({ screen }: { screen: ReportsScreenModel }) {
  return (
    <View className="gap-6">
      <SummaryHero
        view={screen.summary}
        isError={screen.isError}
        onRetry={screen.retry}
        onLog={screen.logExpense}
        onRefreshInsight={screen.refreshInsight}
      />

      {screen.summary?.isEmpty ? null : (
        <>
          <PulseCard view={screen.pulse} />

          <DailyBarChart
            view={screen.dailyChart}
            onMode={screen.setDailyChartMode}
            onPrevWeek={screen.prevChartWeek}
            onNextWeek={screen.nextChartWeek}
            onSelectDay={screen.selectDay}
          />

          <DailyHeatmap view={screen.heatmap} onSelectDay={screen.selectDay} />

          <CategoryBreakdown
            view={screen.breakdown}
            onKind={screen.setKind}
            onOpen={screen.openCategory}
            onToggle={screen.toggleExpanded}
            onShowAll={screen.showAllCategories}
          />
        </>
      )}

      <CashFlow view={screen.cashFlow} onRange={screen.setRange} onSelect={screen.selectBar} />

      {screen.netWorth ? (
        <NetWorthChart
          view={screen.netWorth}
          onRange={screen.setNetWorthRange}
          onSelect={screen.selectNetWorthDay}
        />
      ) : null}
    </View>
  )
}
