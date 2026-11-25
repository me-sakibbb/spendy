import { formatDayLabel } from '@spendy/core'
import { Icon, Screen, Skeleton, Text } from '@spendy/ui'
import { View } from 'react-native'

import { AppTopBar } from '../../components/app-top-bar'
import { TransactionDetailsSheet } from '../activity/details-sheet'
import { ConfirmBillSheet } from '../recurring'
import { PendingSmsSection, ReviewSmsSheet } from '../sms'
import { HomeBalances } from './balances'
import { SectionHeader, Tile } from './components'
import { SafeToSpendHero } from './hero'
import { MonthTile } from './month-tile'
import { useHomeScreen } from './hooks'
import { QuickLog } from './quick-log'
import { RecentActivity } from './recent'
import { RemindersSection } from './reminders'
import { SpendRhythm } from './spend-rhythm'
import { Watchlist } from './watchlist'

/**
 * Home tab. Route / on both apps. Clean daily spending hero, one-tap quick log, upcoming
 * reminders, recent activity, and a focused dashboard overview below.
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

      <HomeBalances
        accounts={home.homeBalances}
        lowCash={home.lowCashAlert}
        onOpenAccount={home.go.account}
        onOpenMoney={home.go.money}
        onReorder={home.reorderHomeBalances}
      />

      <QuickLog items={home.quickLog} onLog={home.logCategory} onOther={home.logOther} />

      <PendingSmsSection
        items={home.sms.items}
        accountsById={home.sms.accountsById}
        categoriesById={home.sms.categoriesById}
        isScanning={home.sms.isScanning}
        onScan={home.sms.scanNow}
        onReview={home.sms.openReview}
        onQuickConfirm={home.sms.quickConfirm}
        onDismiss={home.sms.dismiss}
      />

      <RemindersSection
        items={home.reminders}
        isPending={home.remindersPending}
        onOpenItem={home.openReminder}
        onQuickConfirm={(item) => home.confirmBill.open(item.rule)}
        onSeeAll={home.go.recurring}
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

      <Watchlist items={home.watchlist} onOpenBudgets={home.go.budgets} />

      <View className="gap-1">
        <SectionHeader title="Overview" />
        <View className="flex-row items-stretch gap-2.5">
          <View className="flex-1">
            <Tile onPress={home.go.money} label="Net worth. Open Money" fill>
              <View className="flex-row items-center justify-between">
                <View className="bg-secondary h-9 w-9 items-center justify-center rounded-md">
                  <Icon name="landmark" size={18} className="text-muted-foreground" />
                </View>
                <Icon name="chevron-right" size={16} className="text-muted-foreground" />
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
                <Text className="text-muted-foreground text-[13px]" numberOfLines={1}>
                  {home.netWorth?.accountsLabel ?? ' '}
                </Text>
              </View>
            </Tile>
          </View>
          <View className="flex-1">
            <MonthTile view={home.monthSummary} onPress={home.go.reports} />
          </View>
        </View>
      </View>

      <SpendRhythm view={home.rhythm} onPress={home.go.activity} />

      <TransactionDetailsSheet
        details={home.recent.details.selected}
        onClose={home.recent.details.closeDetails}
        onEdit={home.recent.details.editSelected}
        onDelete={home.recent.details.deleteSelected}
      />

      <ConfirmBillSheet sheet={home.confirmBill} />

      <ReviewSmsSheet
        item={home.sms.reviewing}
        accounts={home.sms.accounts}
        categories={home.sms.categories}
        isConfirming={home.sms.isConfirming}
        isDismissing={home.sms.isDismissing}
        onClose={home.sms.closeReview}
        onConfirm={home.sms.confirmFromSheet}
        onDismiss={home.sms.dismissById}
      />
    </Screen>
  )
}
