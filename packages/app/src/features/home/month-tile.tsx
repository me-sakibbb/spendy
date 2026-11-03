import { cn, Icon, Skeleton, Text } from '@spendy/ui'
import { View } from 'react-native'

import { HEADLINE_TITLES, type MonthSummaryTileView } from '../reports/hooks'
import { Tile } from './components'

/** This month at a glance (F23); opens Reports. Sits beside the net worth tile. */
export function MonthTile({
  view,
  className,
  onPress,
}: {
  view: MonthSummaryTileView | null
  className?: string
  onPress: () => void
}) {
  const title = view ? HEADLINE_TITLES[view.headline] : ''
  const overspent = view?.headline === 'overspent'
  return (
    <Tile
      onPress={onPress}
      label={view ? `This month. ${title} ${view.amountLabel}. Open reports` : 'Open reports'}
      className={cn('h-full', className)}
    >
      <View className="flex-row items-center justify-between">
        <View className="bg-secondary h-9 w-9 items-center justify-center rounded-md">
          <Icon name="chart-pie" size={18} className="text-muted-foreground" />
        </View>
        <Icon name="chevron-right" size={16} className="text-muted-foreground" />
      </View>
      <View className="gap-0.5">
        <Text className="text-muted-foreground text-[13px]">
          {view && !view.isEmpty ? `${title} this month` : 'This month'}
        </Text>
        {!view ? (
          <Skeleton className="h-7 w-24" />
        ) : (
          <Text
            className={cn(
              'text-lg font-bold tabular-nums tracking-tight',
              overspent && 'text-destructive',
            )}
            adjustsFontSizeToFit
            numberOfLines={1}
          >
            {view.isEmpty ? 'Reports' : view.amountLabel}
          </Text>
        )}
        {view?.spentOfIncomePercent != null ? (
          <View aria-hidden className="bg-secondary my-1 h-1 overflow-hidden rounded-full">
            <View
              className={cn('h-1 rounded-full', overspent ? 'bg-destructive' : 'bg-primary')}
              style={{ width: `${view.spentOfIncomePercent}%` }}
            />
          </View>
        ) : null}
        <Text className="text-muted-foreground text-[13px]" numberOfLines={1}>
          {view?.isEmpty ? 'Income, spending, trends' : (view?.rateLabel ?? ' ')}
        </Text>
      </View>
    </Tile>
  )
}
