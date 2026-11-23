import { cn, Icon, PressableScale, Text } from '@spendy/ui'
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'

/** Section title with an optional trailing link ("See all"). */
export function SectionHeader({
  title,
  actionLabel,
  onAction,
}: {
  title: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <View className="min-h-11 flex-row items-center justify-between">
      <Text className="text-base font-semibold tracking-tight">{title}</Text>
      {actionLabel && onAction ? (
        <Pressable
          role="link"
          hitSlop={8}
          onPress={onAction}
          className="-mr-1 h-11 flex-row items-center gap-0.5 px-1 active:opacity-70"
        >
          <Text className="text-link text-sm font-semibold">{actionLabel}</Text>
          <Icon name="chevron-right" size={16} className="text-link" />
        </Pressable>
      ) : null}
    </View>
  )
}

/** A card tile that can be tapped. */
export function Tile({
  children,
  onPress,
  label,
  fill = false,
  className,
}: {
  children: ReactNode
  onPress?: () => void
  label?: string
  /** Grow to match a taller sibling in a flex row (safe in Android ScrollViews, unlike `h-full`). */
  fill?: boolean
  className?: string
}) {
  const body = (
    <View
      className={cn(
        'bg-card border-border gap-3 rounded-lg border p-4',
        fill && 'grow',
        className,
      )}
    >
      {children}
    </View>
  )
  if (!onPress) return body
  return (
    <PressableScale
      role="button"
      aria-label={label}
      onPress={onPress}
      containerClassName={fill ? 'grow' : undefined}
      className={fill ? 'grow' : undefined}
    >
      {body}
    </PressableScale>
  )
}
