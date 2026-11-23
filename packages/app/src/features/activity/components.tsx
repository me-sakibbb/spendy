import { AccountMark, cn, Icon, ListRow, Text } from '@spendy/ui'
import { View } from 'react-native'

import { AMOUNT_TONE_CLASS } from './amount-tone'
import type { ActivityRowItem } from './hooks'

/** One transaction row (Activity list, Home's recent list). */
export function ActivityRow({
  item,
  onPress,
  className,
}: {
  item: ActivityRowItem
  onPress: () => void
  className?: string
}) {
  return (
    <ListRow
      className={className}
      title={item.title}
      subtitle={item.subtitle}
      leading={<AccountMark icon={item.icon} color={item.color} />}
      onPress={onPress}
      trailing={
        <View className="shrink-0 items-end gap-0.5">
          <Text
            className={cn('font-semibold tabular-nums', AMOUNT_TONE_CLASS[item.tone])}
            numberOfLines={1}
          >
            {item.amountLabel}
          </Text>
          <View className="flex-row items-center gap-1">
            {item.isRecurring ? (
              <Icon name="repeat" size={12} className="text-muted-foreground" />
            ) : null}
            <Text className="text-muted-foreground text-sm tabular-nums">{item.time}</Text>
          </View>
        </View>
      }
    />
  )
}
