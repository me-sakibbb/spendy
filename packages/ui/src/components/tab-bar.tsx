import { Pressable, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { cn } from '../lib/utils'
import { Icon } from './icon'
import { Text } from './text'

type TabBarItem = {
  key: string
  label: string
  icon: string
  active: boolean
  onPress: () => void
}

type TabBarAction = {
  label: string
  icon: string
  onPress: () => void
}

type TabBarProps = {
  items: TabBarItem[]
  /** Mint circle in the middle slot (e.g. Add); items are split evenly around it. */
  centerAction?: TabBarAction
}

/** Bottom navigation for the signed-in area. Presentational; routing lives in @spendy/app. */
function TabBar({ items, centerAction }: TabBarProps) {
  const half = Math.ceil(items.length / 2)
  const left = centerAction ? items.slice(0, half) : items
  const right = centerAction ? items.slice(half) : []

  return (
    <SafeAreaView edges={['bottom']} className="bg-card border-border border-t">
      <View role="tablist" className="w-full max-w-md flex-row self-center">
        {left.map((item) => (
          <Tab key={item.key} item={item} />
        ))}
        {centerAction ? (
          <View className="flex-1 items-center justify-center py-1.5">
            <Pressable
              role="button"
              aria-label={centerAction.label}
              onPress={centerAction.onPress}
              className="bg-primary h-14 w-14 items-center justify-center rounded-full active:scale-95 active:opacity-90"
            >
              <Icon name={centerAction.icon} size={26} className="text-primary-foreground" />
            </Pressable>
          </View>
        ) : null}
        {right.map((item) => (
          <Tab key={item.key} item={item} />
        ))}
      </View>
    </SafeAreaView>
  )
}

function Tab({ item }: { item: TabBarItem }) {
  return (
    <Pressable
      role="tab"
      aria-selected={item.active}
      aria-label={item.label}
      onPress={item.onPress}
      className="min-h-14 flex-1 items-center justify-center gap-1 py-2 active:opacity-70"
    >
      <Icon
        name={item.icon}
        size={22}
        className={item.active ? 'text-link' : 'text-muted-foreground'}
      />
      <Text
        className={cn(
          'text-[11px] font-semibold',
          item.active ? 'text-link' : 'text-muted-foreground',
        )}
      >
        {item.label}
      </Text>
    </Pressable>
  )
}

export { TabBar }
export type { TabBarAction, TabBarItem, TabBarProps }
