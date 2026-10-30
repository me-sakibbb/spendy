import * as React from 'react'
import { Pressable } from 'react-native'

import { cn } from '../lib/utils'
import { Icon } from './icon'
import { Text } from './text'

type ChipProps = Omit<React.ComponentProps<typeof Pressable>, 'children'> & {
  label: string
  selected?: boolean
  /** Leading visual, e.g. a category icon. */
  leading?: React.ReactNode
  /** Shows an × and makes the whole chip remove itself (active filters, tags). */
  removable?: boolean
}

/** Pill for picking (accounts, categories) or showing removable values (tags, filters). */
function Chip({ label, selected, leading, removable, className, ...props }: ChipProps) {
  return (
    <Pressable
      role={removable ? 'button' : 'checkbox'}
      aria-checked={removable ? undefined : Boolean(selected)}
      aria-label={removable ? `Remove ${label}` : label}
      className={cn(
        'h-10 flex-row items-center gap-1.5 rounded-full border px-3.5 active:opacity-80',
        selected ? 'border-primary bg-primary' : 'border-border bg-card',
        className,
      )}
      {...props}
    >
      {leading}
      <Text
        numberOfLines={1}
        className={cn('text-sm font-medium', selected && 'text-primary-foreground')}
      >
        {label}
      </Text>
      {removable ? (
        <Icon
          name="x"
          size={16}
          className={selected ? 'text-primary-foreground' : 'text-muted-foreground'}
        />
      ) : null}
    </Pressable>
  )
}

export { Chip }
export type { ChipProps }
