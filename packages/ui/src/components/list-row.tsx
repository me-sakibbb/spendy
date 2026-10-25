import * as React from 'react'
import { Pressable, View } from 'react-native'

import { cn } from '../lib/utils'
import { Text } from './text'

type ListRowProps = Omit<React.ComponentProps<typeof Pressable>, 'children'> & {
  title: string
  subtitle?: string
  /** Leading visual, e.g. an AccountMark. */
  leading?: React.ReactNode
  /** Trailing content, e.g. a balance or a chevron. */
  trailing?: React.ReactNode
}

/** A card row for lists (accounts, catalog templates). Pressable when `onPress` is given. */
function ListRow({ title, subtitle, leading, trailing, className, ...props }: ListRowProps) {
  return (
    <Pressable
      disabled={!props.onPress}
      className={cn(
        'bg-card border-border min-h-16 flex-row items-center gap-3 rounded-lg border px-4 py-3 active:opacity-80',
        className,
      )}
      {...props}
    >
      {leading}
      <View className="flex-1 gap-0.5">
        <Text className="font-medium" numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text className="text-muted-foreground text-sm" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </Pressable>
  )
}

export { ListRow }
export type { ListRowProps }
