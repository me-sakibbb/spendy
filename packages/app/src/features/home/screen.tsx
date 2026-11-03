import { formatDayLabel } from '@spendy/core'
import { Icon, Screen, Skeleton, Text } from '@spendy/ui'
import { View } from 'react-native'

import { AppTopBar } from '../../components/app-top-bar'
import { TransactionDetailsSheet } from '../activity/details-sheet'
import { ComingSoonTile, SectionHeader, Tile } from './components'
import { SafeToSpendHero } from './hero'
import { useHomeScreen } from './hooks'
import { QuickLog } from './quick-log'
import { RecentActivity } from './recent'
import { SpendRhythm } from './spend-rhythm'
import { Watchlist } from './watchlist'

/**
 * Home tab. Route / on both apps. Answers "what can I still spend today?" (F19), then makes
 * logging one tap away and surfaces what needs attention.
 */
export function HomeScreen() {
  const home = useHomeScreen()

  return (
    <Screen className="gap-6" refreshing={home.refreshing} onRefresh={home.refresh}>
      <AppTopBar title={home.greeting} subtitle={formatDayLabel()} />

      <SafeToSpendHero
        view={home.hero}
        isError={home.heroError}
        hidden={home.hidden}
        onToggleHidden={home.toggleHidden}
        onRetry={home.retryHero}
        onOpenBudgets={home.go.budgets}
      />

      <QuickLog items={home.quickLog} onLog={home.logCategory} onOther={home.logOther} />

      <SpendRhythm view={home.rhythm} onPress={home.go.activity} />

      <Watchlist items={home.watchlist} onOpenBudgets={home.go.budgets} />

      <View className="gap-1">
        <SectionHeader title="Overview" />
        <View className="flex-row gap-2.5">
          <View className="flex-1">
            <Tile onPress={home.go.money} label="Net worth. Open Money" className="h-full">
              <View className="bg-secondary h-9 w-9 items-center justify-center rounded-md">
                <Icon name="landmark" size={18} className="text-muted-foreground" />
              </View>
              <View className="gap-0.5">
                <Text className="text-muted-foreground text-[13px]">Net worth</Text>
                {home.netWorth ? (
                  <Text
                    className="text-lg font-bold tabular-nums tracking-tight"
                    adjustsFontSizeToFit
                    numberOfLines={1}
                  >
                    {home.netWorth.totalLabel}
                  </Text>
                ) : (
                  <Skeleton className="h-7 w-24" />
                )}
                <Text className="text-muted-foreground text-[13px]">
                  {home.netWorth?.accountsLabel ?? ' '}
                </Text>
              </View>
            </Tile>
          </View>
          <ComingSoonTile
            className="flex-1"
            icon="chart-pie"
            title="This month"
            description="Income, spending and savings rate."
            feature="F23"
          />
        </View>
      </View>

      <ComingSoonTile
        icon="calendar-clock"
        title="Coming up"
        description="Bills, subscriptions and loan repayments due in the next few days."
        feature="F10, F29"
      />

      <RecentActivity
        rows={home.recent.rows}
        isPending={home.recent.isPending}
        isError={home.recent.isError}
        emptyLabel={home.recent.emptyLabel}
        onRetry={() => void home.recent.refetch()}
        onOpen={home.recent.details.openDetails}
        onSeeAll={home.go.activity}
      />

      <View className="flex-row gap-2.5">
        <ComingSoonTile
          className="flex-1"
          icon="lightbulb"
          title="Insights"
          description="Unusual spending and pace warnings."
          feature="F38"
        />
        <ComingSoonTile
          className="flex-1"
          icon="target"
          title="Goals"
          description="Save toward a target by a date."
          feature="F39"
        />
      </View>

      <TransactionDetailsSheet
        details={home.recent.details.selected}
        onClose={home.recent.details.closeDetails}
        onEdit={home.recent.details.editSelected}
        onDelete={home.recent.details.deleteSelected}
      />
    </Screen>
  )
}
