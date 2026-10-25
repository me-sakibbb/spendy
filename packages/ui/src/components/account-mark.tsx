import { View } from 'react-native'

import { cn } from '../lib/utils'
import { Icon } from './icon'

type AccountMarkProps = {
  icon: string
  /** The account's or template's color (user/admin data, so it's a raw value, not a token). */
  color: string
  className?: string
}

/** Icon well for an account or catalog template (F4, F7). */
function AccountMark({ icon, color, className }: AccountMarkProps) {
  return (
    <View
      className={cn('bg-secondary h-10 w-10 items-center justify-center rounded-md', className)}
    >
      <Icon name={icon} color={color} size={20} />
    </View>
  )
}

export { AccountMark }
export type { AccountMarkProps }
