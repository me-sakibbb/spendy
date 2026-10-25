import * as React from 'react'
import { Pressable, View } from 'react-native'

import { cn } from '../lib/utils'
import { Text } from './text'

type ChoiceProps = Omit<React.ComponentProps<typeof Pressable>, 'children'> & {
  selected: boolean
  title: string
  description?: string
  /** Leading visual, e.g. an icon well. */
  leading?: React.ReactNode
}

/** A selectable tile for single-choice lists (theme, currency, account type). */
function Choice({ selected, title, description, leading, className, ...props }: ChoiceProps) {
  return (
    <Pressable
      role="radio"
      aria-checked={selected}
      className={cn(
        'bg-card min-h-14 flex-row items-center gap-3 rounded-lg border-2 px-4 py-3 active:opacity-80',
        selected ? 'border-primary' : 'border-border',
        className,
      )}
      {...props}
    >
      {leading}
      <View className="flex-1 gap-0.5">
        <Text className="font-medium">{title}</Text>
        {description ? <Text className="text-muted-foreground text-sm">{description}</Text> : null}
      </View>
      <View
        className={cn(
          'h-5 w-5 items-center justify-center rounded-full border-2',
          selected ? 'border-primary' : 'border-border',
        )}
      >
        {selected ? <View className="bg-primary h-2.5 w-2.5 rounded-full" /> : null}
      </View>
    </Pressable>
  )
}

export { Choice }
export type { ChoiceProps }
