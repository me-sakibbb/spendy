import * as React from 'react'
import { Pressable, View } from 'react-native'

import { Icon } from './icon'
import { Text } from './text'

type ScreenHeaderProps = {
  title: string
  /** Shows a back button when given. */
  onBack?: () => void
  /** Trailing action, e.g. an Edit button. */
  action?: React.ReactNode
}

/** Screen title row (20/600) with optional back button and trailing action. */
function ScreenHeader({ title, onBack, action }: ScreenHeaderProps) {
  return (
    <View className="min-h-11 flex-row items-center gap-2">
      {onBack ? (
        <Pressable
          role="button"
          aria-label="Back"
          hitSlop={8}
          onPress={onBack}
          className="-ml-2 h-11 w-11 items-center justify-center rounded-md active:opacity-70"
        >
          <Icon name="arrow-left" size={22} className="text-foreground" />
        </Pressable>
      ) : null}
      <Text
        role="heading"
        numberOfLines={1}
        className="flex-1 text-xl font-semibold tracking-tight"
      >
        {title}
      </Text>
      {action}
    </View>
  )
}

export { ScreenHeader }
export type { ScreenHeaderProps }
