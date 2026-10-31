import { AccountMark, Chip, cn, ListRow, Screen, SearchInput, Text } from '@spendy/ui'
import { ActivityIndicator, FlatList, View } from 'react-native'

import { AppTopBar } from '../../components/app-top-bar'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { IconButton, LoadingBlock, RetryBlock } from '../accounts/components'
import { AMOUNT_TONE_CLASS } from './amount-tone'
import { TransactionDetailsSheet } from './details-sheet'
import { useActivityFilters } from './filters'
import { useActivity, type ActivityItem } from './hooks'

/** Activity tab: the month's transactions with search and filters (F9). Route /activity. */
export function ActivityScreen() {
  const router = useAppRouter()
  const activity = useActivity()
  const filters = useActivityFilters()

  function renderItem({ item }: { item: ActivityItem }) {
    if (item.type === 'day') {
      return (
        <Text className="text-muted-foreground pb-2.5 pt-4 text-sm font-medium">{item.label}</Text>
      )
    }
    return (
      <ListRow
        className="mb-2.5"
        title={item.title}
        subtitle={item.subtitle}
        leading={<AccountMark icon={item.icon} color={item.color} />}
        onPress={() => activity.openDetails(item.id)}
        trailing={
          <View className="shrink-0 items-end gap-0.5">
            <Text
              className={cn('font-semibold tabular-nums', AMOUNT_TONE_CLASS[item.tone])}
              numberOfLines={1}
            >
              {item.amountLabel}
            </Text>
            <Text className="text-muted-foreground text-sm tabular-nums">{item.time}</Text>
          </View>
        }
      />
    )
  }

  return (
    <Screen scroll={false}>
      <FlatList
        data={activity.items}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        onEndReached={activity.loadMore}
        onEndReachedThreshold={0.5}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="px-5 pb-28 pt-6"
        ListHeaderComponent={
          <View className="gap-4 pb-2">
            <AppTopBar
              title="Activity"
              showMonth={!activity.rangeActive}
              action={
                <IconButton
                  icon="sliders-horizontal"
                  label="Filters"
                  onPress={() => router.push(ROUTES.activityFilters)}
                />
              }
            />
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
    </Screen>
  )
}
