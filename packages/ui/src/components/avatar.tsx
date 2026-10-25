import { Pressable } from 'react-native'

import { Text } from './text'

type AvatarProps = {
  initials: string
  /** Accessible name when pressable, e.g. "Settings". */
  label?: string
  /** Makes the avatar a button (top bar); without it it's decorative (profile row). */
  onPress?: () => void
}

/** Initials in a round icon well. */
function Avatar({ initials, label, onPress }: AvatarProps) {
  return (
    <Pressable
      role={onPress ? 'button' : undefined}
      aria-label={label}
      disabled={!onPress}
      onPress={onPress}
      className="bg-secondary h-11 w-11 items-center justify-center rounded-full active:opacity-70"
    >
      <Text className="text-sm font-semibold">{initials}</Text>
    </Pressable>
  )
}

export { Avatar }
export type { AvatarProps }
