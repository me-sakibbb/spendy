import * as React from 'react'
import { View } from 'react-native'

import { cn } from '../lib/utils'
import { Text } from './text'

type FieldProps = {
  label?: string
  hint?: string
  error?: string
  className?: string
  children: React.ReactNode
}

/** Label, control and a hint or error line, spaced per the 10px in-group rhythm. */
function Field({ label, hint, error, className, children }: FieldProps) {
  return (
    <View className={cn('gap-2.5', className)}>
      {label ? <Text className="text-sm font-medium">{label}</Text> : null}
      {children}
      {error ? (
        <Text role="alert" className="text-destructive text-sm">
          {error}
        </Text>
      ) : hint ? (
        <Text className="text-muted-foreground text-sm">{hint}</Text>
      ) : null}
    </View>
  )
}

export { Field }
export type { FieldProps }
