import { Pressable, View } from 'react-native'

import { cn } from '../lib/utils'
import { Text } from './text'

type SegmentedControlProps<T extends string> = {
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  label?: string
  className?: string
}

/** Two to four mutually exclusive options in one pill, e.g. Expense | Income. */
function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: SegmentedControlProps<T>) {
  return (
    <View
      role="radiogroup"
      aria-label={label}
      className={cn('bg-secondary flex-row rounded-full p-1', className)}
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <Pressable
            key={option.value}
            role="radio"
            aria-checked={selected}
            onPress={() => onChange(option.value)}
            className={cn(
              'h-10 flex-1 items-center justify-center rounded-full active:opacity-80',
              selected && 'bg-card',
            )}
          >
            <Text className={cn('text-sm font-semibold', !selected && 'text-muted-foreground')}>
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export { SegmentedControl }
export type { SegmentedControlProps }
