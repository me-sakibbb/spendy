import { Pressable, View } from 'react-native'

import { cn } from '../lib/utils'
import { Icon } from './icon'
import { Input, type InputProps } from './input'

type SearchInputProps = Omit<InputProps, 'value' | 'onChangeText'> & {
  value: string
  onChangeText: (value: string) => void
}

/** Text input with a search icon and a clear button. */
function SearchInput({ value, onChangeText, className, ...props }: SearchInputProps) {
  return (
    <View className="justify-center">
      <View className="pointer-events-none absolute left-4 z-10">
        <Icon name="search" size={18} className="text-muted-foreground" />
      </View>
      <Input
        value={value}
        onChangeText={onChangeText}
        returnKeyType="search"
        autoCorrect={false}
        className={cn('h-12 pl-11 pr-12', className)}
        {...props}
      />
      {value ? (
        <Pressable
          role="button"
          aria-label="Clear search"
          hitSlop={8}
          onPress={() => onChangeText('')}
          className="absolute right-1 h-11 w-11 items-center justify-center rounded-md active:opacity-70"
        >
          <Icon name="x" size={18} className="text-muted-foreground" />
        </Pressable>
      ) : null}
    </View>
  )
}

export { SearchInput }
export type { SearchInputProps }
