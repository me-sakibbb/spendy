import { Pressable, View } from 'react-native'

import { cn } from '../lib/utils'
import { Icon } from './icon'
import { Text } from './text'

type AmountKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'back'

const ROWS: AmountKey[][] = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['.', '0', 'back'],
]

type AmountKeypadProps = {
  onKey: (key: AmountKey) => void
  /** Hides the decimal point, e.g. for assets with no decimals. */
  decimalDisabled?: boolean
  className?: string
}

/** In-app number pad for quick add (F8): same on web and Android, no system keyboard jump. */
function AmountKeypad({ onKey, decimalDisabled, className }: AmountKeypadProps) {
  return (
    <View className={cn('gap-2', className)}>
      {ROWS.map((row) => (
        <View key={row.join('')} className="flex-row gap-2">
          {row.map((key) => {
            const hidden = key === '.' && decimalDisabled
            return (
              <Pressable
                key={key}
                role="button"
                aria-label={key === 'back' ? 'Delete' : key === '.' ? 'Decimal point' : key}
                disabled={hidden}
                onPress={() => onKey(key)}
                className={cn(
                  'bg-secondary h-14 flex-1 items-center justify-center rounded-lg active:opacity-70',
                  hidden && 'opacity-0',
                )}
              >
                {key === 'back' ? (
                  <Icon name="delete" size={22} className="text-foreground" />
                ) : (
                  <Text className="text-2xl font-medium tabular-nums">{key}</Text>
                )}
              </Pressable>
            )
          })}
        </View>
      ))}
    </View>
  )
}

export { AmountKeypad }
export type { AmountKeypadProps, AmountKey as KeypadKey }
