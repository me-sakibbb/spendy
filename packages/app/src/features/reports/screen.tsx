import { View } from 'react-native'

import { CategoryBreakdown } from './breakdown'
import { CashFlow } from './cash-flow'
import type { ReportsScreenModel } from './hooks'
import { SummaryHero } from './summary-hero'

/**
 * Reports (F23, F24, F26): the Budgets tab's second view, on the shared selected month.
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
      />

      {screen.summary?.isEmpty ? null : (
        <CategoryBreakdown
          view={screen.breakdown}
          onKind={screen.setKind}
          onOpen={screen.openCategory}
          onToggle={screen.toggleExpanded}
          onShowAll={screen.showAllCategories}
        />
      )}

      <CashFlow view={screen.cashFlow} onRange={screen.setRange} onSelect={screen.selectBar} />
    </View>
  )
}
