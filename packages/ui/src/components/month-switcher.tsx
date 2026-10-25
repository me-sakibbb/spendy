import { Pressable, View } from 'react-native'

import { cn } from '../lib/utils'
import { Icon } from './icon'
import { Text } from './text'

type MonthSwitcherProps = {
  label: string
  onPrev: () => void
  onNext: () => void
  /** True on the current month; future months can't be opened. */
  nextDisabled?: boolean
}

/** ‹ October 2026 › */
function MonthSwitcher({ label, onPrev, onNext, nextDisabled }: MonthSwitcherProps) {
  return (
    <View className="flex-row items-center justify-between">
      <Step icon="chevron-left" label="Previous month" onPress={onPrev} />
      <Text aria-live="polite" className="text-base font-semibold">
        {label}
      </Text>
      <Step icon="chevron-right" label="Next month" onPress={onNext} disabled={nextDisabled} />
    </View>
  )
}

function Step({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: string
  label: string
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <Pressable
      role="button"
      aria-label={label}
      disabled={disabled}
      onPress={onPress}
      className={cn(
        'h-11 w-11 items-center justify-center rounded-md active:opacity-70',
        disabled && 'opacity-30',
      )}
    >
      <Icon name={icon} size={22} className="text-foreground" />
    </Pressable>
  )
}

export { MonthSwitcher }
export type { MonthSwitcherProps }
