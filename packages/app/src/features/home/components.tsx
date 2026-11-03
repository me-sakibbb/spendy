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
  className,
}: {
  children: ReactNode
  onPress?: () => void
  label?: string
  className?: string
}) {
  const body = (
    <View className={cn('bg-card border-border gap-3 rounded-lg border p-4', className)}>
      {children}
    </View>
  )
  if (!onPress) return body
  return (
    <PressableScale role="button" aria-label={label} onPress={onPress}>
      {body}
    </PressableScale>
  )
}

/**
 * Where a feature that hasn't landed yet will live. Quiet on purpose: it says what will show
 * here and which feature brings it. Remove each one with its feature.
 */
export function ComingSoonTile({
  icon,
  title,
  description,
  feature,
  className,
}: {
  icon: string
  title: string
  description: string
  feature: string
  className?: string
}) {
  return (
    <View
      aria-label={`${title}, coming with ${feature}`}
      className={cn('border-border gap-3 rounded-lg border border-dashed p-4', className)}
    >
      <View className="flex-row items-center justify-between">
        <View className="bg-secondary h-9 w-9 items-center justify-center rounded-md">
          <Icon name={icon} size={18} className="text-muted-foreground" />
        </View>
        <View className="bg-secondary rounded-full px-2 py-0.5">
          <Text className="text-muted-foreground text-[11px] font-semibold">Soon · {feature}</Text>
        </View>
      </View>
      <View className="gap-0.5">
        <Text className="text-[15px] font-semibold">{title}</Text>
        <Text className="text-muted-foreground text-[13px] leading-5">{description}</Text>
      </View>
    </View>
  )
}
