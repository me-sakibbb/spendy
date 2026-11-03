import { AccountMark, Icon, PressableScale, Skeleton, Text } from '@spendy/ui'
import { ScrollView, View } from 'react-native'

import { SectionHeader } from './components'
import type { QuickLogItem } from './hooks'

function Pill({
  label,
  onPress,
  leading,
  dashed,
}: {
  label: string
  onPress: () => void
  leading: React.ReactNode
  dashed?: boolean
}) {
  return (
    <PressableScale role="button" aria-label={`Log ${label}`} onPress={onPress}>
      <View
        className={
          dashed
            ? 'border-border h-14 flex-row items-center gap-2.5 rounded-lg border border-dashed pl-2 pr-4'
            : 'bg-card border-border h-14 flex-row items-center gap-2.5 rounded-lg border pl-2 pr-4'
        }
      >
        {leading}
        <Text className="text-sm font-medium" numberOfLines={1}>
          {label}
        </Text>
      </View>
    </PressableScale>
  )
}

/** One tap to start logging in a recent category (F8). */
export function QuickLog({
  items,
  onLog,
  onOther,
}: {
  items: QuickLogItem[] | null
  onLog: (categoryId: string) => void
  onOther: () => void
}) {
  return (
    <View className="gap-1">
      <SectionHeader title="Quick log" />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="-mx-5"
        contentContainerClassName="gap-2.5 px-5"
      >
        {items === null
          ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-32 rounded-lg" />)
          : items.map((item) => (
              <Pill
                key={item.id}
                label={item.name}
                onPress={() => onLog(item.id)}
                leading={
                  <AccountMark
                    icon={item.icon}
                    color={item.color || undefined}
                    className="h-10 w-10"
                  />
                }
              />
            ))}
        {items !== null ? (
          <Pill
            label="Other"
            dashed
            onPress={onOther}
            leading={
              <View className="bg-secondary h-10 w-10 items-center justify-center rounded-md">
                <Icon name="plus" size={20} className="text-muted-foreground" />
              </View>
            }
          />
        ) : null}
      </ScrollView>
    </View>
  )
}
