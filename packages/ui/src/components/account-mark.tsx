import { View } from 'react-native'

import { cn } from '../lib/utils'
import { Icon } from './icon'

type AccountMarkProps = {
  icon: string
  /**
   * The account's, template's or category's color (user/admin data, so it's a raw value, not a
   * token). Without it the icon uses the muted text color.
   */
  color?: string
  className?: string
}

/** Icon well for an account, catalog template (F4, F7) or category (F13). */
function AccountMark({ icon, color, className }: AccountMarkProps) {
  return (
    <View
      className={cn('bg-secondary h-10 w-10 items-center justify-center rounded-md', className)}
    >
      <Icon
        name={icon}
        color={color}
        size={20}
        className={color ? undefined : 'text-muted-foreground'}
      />
    </View>
  )
}

export { AccountMark }
export type { AccountMarkProps }
