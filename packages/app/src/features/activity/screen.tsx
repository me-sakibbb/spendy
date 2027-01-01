import { Chip, cn, Icon, Screen, SearchInput, SegmentedControl, Text } from '@spendy/ui'
import { useState } from 'react'
import { ActivityIndicator, FlatList, ScrollView, View } from 'react-native'

import { AppMonthSwitcher, AppTopBar } from '../../components/app-top-bar'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { IconButton, LoadingBlock, RetryBlock } from '../accounts/components'
import { ReminderRow } from '../home/reminders'
import { ConfirmBillSheet, RecurringPanel } from '../recurring'
import { PendingSmsSection, usePendingSmsController } from '../sms'
import { ActivityRow } from './components'
import { TransactionDetailsSheet } from './details-sheet'
import { useActivityFilters } from './filters'
import {
  ACTIVITY_TAB_VIEWS,
  REMINDER_FILTERS,
  useActivity,
  useActivityReminders,
  useActivityTab,
  type ActivityItem,
  type ActivityTabView,
} from './hooks'

function TransactionsContent() {
  const router = useAppRouter()
  const activity = useActivity()
  const filters = useActivityFilters()
  const sms = usePendingSmsController()

  function renderItem({ item }: { item: ActivityItem }) {
    if (item.type === 'day') {
      return (
        <Text className="text-muted-foreground pb-2.5 pt-4 text-sm font-medium">{item.label}</Text>
      )
    }
    return (
      <ActivityRow className="mb-2.5" item={item} onPress={() => activity.openDetails(item.id)} />
    )
  }

  return (
    <>
      <FlatList
        className="flex-1"
        data={activity.items}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        onEndReached={activity.loadMore}
        onEndReachedThreshold={0.5}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="px-5 pb-28"
        ListHeaderComponent={
          <View className="gap-4 pb-2">
            <PendingSmsSection
              items={sms.items}
              accountsById={sms.accountsById}
              categoriesById={sms.categoriesById}
              loansById={sms.loansById}
              contactsById={sms.contactsById}
              receivablesById={sms.receivablesById}
              recurringById={sms.recurringById}
              isScanning={sms.isScanning}
              onScan={sms.scanNow}
              onReview={(item) => router.push(ROUTES.addFromSmsImport(item.id))}
              onQuickConfirm={sms.quickConfirm}
              onDismiss={sms.dismiss}
            />
            {!activity.rangeActive ? <AppMonthSwitcher /> : null}
            <SearchInput
              value={filters.state.search}
              onChangeText={(value) => filters.set('search', value)}
              placeholder="Search notes"
              aria-label="Search notes"
            />
            {activity.chips.length > 0 ? (
              <View className="flex-row flex-wrap gap-2">
                {activity.chips.map((chip) => (
                  <Chip key={chip.key} label={chip.label} removable onPress={chip.onRemove} />
                ))}
                <Chip label="Clear all" onPress={filters.reset} />
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          activity.isPending ? (
            <LoadingBlock />
          ) : activity.isError ? (
            <RetryBlock message="Couldn't load transactions." onRetry={activity.refetch} />
          ) : (
            <Text className="text-muted-foreground py-6">
              {activity.hasFilters
                ? 'No transactions match these filters.'
                : 'No transactions yet. Tap + to add one.'}
            </Text>
          )
        }
        ListFooterComponent={
          activity.isLoadingMore ? (
            <View className="items-center py-4">
              <ActivityIndicator className="text-primary" />
            </View>
          ) : undefined
        }
      />
      <TransactionDetailsSheet
        details={activity.selected}
        onClose={activity.closeDetails}
        onEdit={activity.editSelected}
        onDelete={activity.deleteSelected}
      />
    </>
  )
}

function RemindersContent({ filtersOpen }: { filtersOpen: boolean }) {
  const reminders = useActivityReminders()

  return (
    <>
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pb-28"
        keyboardShouldPersistTaps="handled"
      >
        {filtersOpen || reminders.hasFilter ? (
          <View className="flex-row flex-wrap gap-2">
            {REMINDER_FILTERS.map((opt) => (
              <Chip
                key={opt.value}
                label={opt.label}
                selected={reminders.filter === opt.value}
                onPress={() => reminders.setFilter(opt.value)}
              />
            ))}
          </View>
        ) : null}

        {reminders.isPending ? (
          <LoadingBlock />
        ) : reminders.isError ? (
          <RetryBlock message="Couldn't load reminders." onRetry={reminders.refetch} />
        ) : reminders.groups.length === 0 ? (
          reminders.hasFilter ? (
            <Text className="text-muted-foreground py-6">No reminders match this filter.</Text>
          ) : (
            <View className="bg-card border-border flex-row items-center gap-3 rounded-lg border px-4 py-4">
              <View className="bg-secondary h-10 w-10 items-center justify-center rounded-md">
                <Icon name="calendar-clock" size={18} className="text-muted-foreground" />
              </View>
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-[15px] font-medium">All caught up</Text>
                <Text className="text-muted-foreground text-[13px]">
                  Overdue and upcoming bills, loan dates and receivables appear here.
                </Text>
              </View>
            </View>
          )
        ) : (
          <View className="gap-6">
            {reminders.groups.map((group) => (
              <View key={group.key} className="gap-2.5">
                <View className="flex-row items-center justify-between">
                  <Text
                    className={cn(
                      'text-sm font-semibold',
                      group.tone === 'alert'
                        ? 'text-amber-600 dark:text-amber-400'
                        : group.tone === 'overdue'
                          ? 'text-destructive'
                          : group.tone === 'today'
                            ? 'text-link'
                            : 'text-muted-foreground',
                    )}
                  >
                    {group.title}
                  </Text>
                  <Text className="text-muted-foreground text-xs tabular-nums">
                    {group.items.length}
                  </Text>
                </View>
                <View className="gap-2.5">
                  {group.items.map((item) => (
                    <ReminderRow
                      key={`${item.kind}:${item.id}`}
                      item={item}
                      onPress={() => reminders.openReminder(item)}
                      onQuickConfirm={
                        item.kind === 'recurring' ? () => reminders.quickConfirm(item) : undefined
                      }
                      onLowBalanceAction={
                        item.kind === 'low_balance'
                          ? () => reminders.openLowBalanceAction(item)
                          : undefined
                      }
                    />
                  ))}
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <ConfirmBillSheet sheet={reminders.confirmBill} />
    </>
  )
}

function RecurringContent() {
  return (
    <ScrollView
      className="flex-1"
      contentContainerClassName="gap-5 px-5 pb-28"
      keyboardShouldPersistTaps="handled"
    >
      <RecurringPanel />
    </ScrollView>
  )
}

/** Activity tab: Transactions (F9), Reminders and Recurring (F10). Route /activity. */
export function ActivityScreen() {
  const router = useAppRouter()
  const tab = useActivityTab()
  const [reminderFiltersOpen, setReminderFiltersOpen] = useState(false)

  return (
    <Screen scroll={false}>
      <View className="gap-4 px-5 pb-4 pt-6">
        <AppTopBar
          title="Activity"
          action={
            tab.view === 'recurring' ? (
              <IconButton
                icon="plus"
                label="New recurring"
                onPress={() => router.push(ROUTES.recurringNew)}
              />
            ) : (
              <IconButton
                icon="sliders-horizontal"
                label={tab.view === 'reminders' ? 'Filter reminders' : 'Filters'}
                onPress={
                  tab.view === 'reminders'
                    ? () => setReminderFiltersOpen((open) => !open)
                    : () => router.push(ROUTES.activityFilters)
                }
              />
            )
          }
        />
        <SegmentedControl<ActivityTabView>
          label="Transactions, reminders or recurring"
          options={ACTIVITY_TAB_VIEWS}
          value={tab.view}
          onChange={tab.setView}
        />
      </View>

      {tab.view === 'reminders' ? (
        <RemindersContent filtersOpen={reminderFiltersOpen} />
      ) : tab.view === 'recurring' ? (
        <RecurringContent />
      ) : (
        <TransactionsContent />
      )}
    </Screen>
  )
}
