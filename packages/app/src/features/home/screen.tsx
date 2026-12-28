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
    <Screen className="gap-4" refreshing={home.refreshing} onRefresh={home.refresh}>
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
        onOpenAccount={home.go.account}
        onOpenMoney={home.go.money}
        onReorder={home.reorderHomeBalances}
      />

      <RemindersSection
        items={home.reminders}
        isPending={home.remindersPending}
        onOpenItem={home.openReminder}
        onQuickConfirm={(item) => home.confirmBill.open(item.rule)}
        onLowBalanceAction={home.openLowBalanceAction}
        onSeeAll={home.go.reminders}
      />

      <RecentActivity
        hasPending={home.pendingSms.items.length > 0}
        pending={
          <PendingSmsSection
            embedded
            hideAmounts={home.hidden}
            items={home.pendingSms.items}
            accountsById={home.pendingSms.accountsById}
            categoriesById={home.pendingSms.categoriesById}
            loansById={home.pendingSms.loansById}
            contactsById={home.pendingSms.contactsById}
            receivablesById={home.pendingSms.receivablesById}
            recurringById={home.pendingSms.recurringById}
            isScanning={home.pendingSms.isScanning}
            onScan={home.pendingSms.scanNow}
            onReview={home.reviewPendingSms}
            onQuickConfirm={home.pendingSms.quickConfirm}
            onDismiss={home.pendingSms.dismiss}
          />
        }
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
        item={home.pendingSms.reviewing}
        accounts={home.pendingSms.accounts}
        categories={home.pendingSms.categories}
        openLoans={home.pendingSms.openLoans}
        contacts={home.pendingSms.contacts}
        receivables={home.pendingSms.receivables}
        recurringRules={home.pendingSms.recurringRules}
        isConfirming={home.pendingSms.isConfirming}
        isDismissing={home.pendingSms.isDismissing}
        isReanalyzing={home.pendingSms.isReanalyzing}
        onClose={home.pendingSms.closeReview}
        onConfirm={home.pendingSms.confirmFromSheet}
        onDismiss={home.pendingSms.dismissById}
        onReanalyze={home.pendingSms.reanalyze}
      />
    </Screen>
  )
}
