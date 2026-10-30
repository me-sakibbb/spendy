import { Pressable, View } from 'react-native'

import { cn } from '../lib/utils'
import { Text } from './text'

type ToastProps = {
  message: string
  /** Optional action, e.g. Undo. */
  actionLabel?: string
  onAction?: () => void
  className?: string
}

/** Short confirmation pinned above the tab bar, with an optional action (Undo). */
function Toast({ message, actionLabel, onAction, className }: ToastProps) {
  return (
    <View
      role="status"
      aria-live="polite"
      className={cn(
        'bg-hero border-hero-border min-h-12 flex-row items-center gap-3 rounded-lg border px-4 py-2',
        className,
      )}
    >
      <Text className="text-hero-foreground flex-1 text-sm">{message}</Text>
      {actionLabel && onAction ? (
        <Pressable
          role="button"
          hitSlop={8}
          onPress={onAction}
          className="h-10 justify-center rounded-md px-2 active:opacity-70"
        >
          <Text className="text-primary text-sm font-semibold">{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

export { Toast }
export type { ToastProps }
