import * as React from 'react'
import { View } from 'react-native'

import { Text } from './text'

type TopBarProps = {
  title: string
  /** Secondary line under the title, e.g. today's date on Home. */
  subtitle?: string
  /** Right-side controls: sync status, avatar, screen actions. */
  trailing?: React.ReactNode
  /** Rendered under the title row, e.g. a month switcher. */
  children?: React.ReactNode
}

/** Header of a tab root screen (20/600 title). Stack screens use ScreenHeader instead. */
function TopBar({ title, subtitle, trailing, children }: TopBarProps) {
  return (
    <View className="gap-2.5">
      <View className="min-h-11 flex-row items-center gap-3">
        <View className="flex-1">
          <Text role="heading" numberOfLines={1} className="text-xl font-semibold tracking-tight">
            {title}
          </Text>
          {subtitle ? (
            <Text numberOfLines={1} className="text-muted-foreground text-[13px]">
              {subtitle}
            </Text>
          ) : null}
        </View>
        {trailing ? <View className="flex-row items-center gap-2">{trailing}</View> : null}
      </View>
      {children}
    </View>
  )
}

export { TopBar }
export type { TopBarProps }
