import * as React from 'react'
import { Pressable, View } from 'react-native'

import { cn } from '../lib/utils'

type SwitchProps = Omit<React.ComponentProps<typeof Pressable>, 'onPress' | 'children'> & {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
}

/** Token-styled toggle (RN's Switch needs raw color values). */
function Switch({ checked, onCheckedChange, className, ...props }: SwitchProps) {
  return (
    <Pressable
      role="switch"
      aria-checked={checked}
      hitSlop={8}
      onPress={() => onCheckedChange(!checked)}
      className={cn(
        'h-8 w-14 justify-center rounded-full px-1',
        checked ? 'bg-primary' : 'bg-secondary border-border border',
        className,
      )}
      {...props}
    >
      <View
        className={cn(
          'h-6 w-6 rounded-full',
          checked ? 'bg-primary-foreground self-end' : 'bg-muted-foreground self-start',
        )}
      />
    </Pressable>
  )
}

export { Switch }
export type { SwitchProps }
