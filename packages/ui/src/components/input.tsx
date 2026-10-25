import { cssInterop } from 'nativewind'
import * as React from 'react'
import { TextInput } from 'react-native'

import { cn } from '../lib/utils'

// Lets placeholder color come from a token class instead of a hard-coded value.
cssInterop(TextInput, {
  className: { target: 'style', nativeStyleToProp: { textAlign: true } },
  placeholderClassName: { target: false, nativeStyleToProp: { color: 'placeholderTextColor' } },
})

type InputProps = React.ComponentProps<typeof TextInput> & {
  placeholderClassName?: string
  invalid?: boolean
}

function Input({ className, placeholderClassName, invalid, editable, ...props }: InputProps) {
  return (
    <TextInput
      className={cn(
        'bg-secondary text-foreground h-14 rounded-lg border border-transparent px-4 font-sans text-base',
        // placeholderClassName only maps on native; web styles ::placeholder directly.
        'web:outline-none web:focus:border-ring web:placeholder:text-muted-foreground',
        invalid && 'border-destructive',
        editable === false && 'opacity-50',
        className,
      )}
      placeholderClassName={cn('text-muted-foreground', placeholderClassName)}
      editable={editable}
      aria-invalid={invalid}
      {...props}
    />
  )
}

export { Input }
export type { InputProps }
