import { cn, Field, Input, Text, type InputProps } from '@spendy/ui'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form'

type FormInputProps<T extends FieldValues, TOut extends FieldValues> = Omit<
  InputProps,
  'value' | 'onChangeText' | 'onBlur'
> & {
  control: Control<T, unknown, TOut>
  name: Path<T>
  label?: string
  hint?: string
}

/**
 * A text input bound to a react-hook-form field, showing its validation error.
 * Password fields (`secureTextEntry`) get a Show/Hide toggle, since there's no repeat field.
 */
export function FormInput<T extends FieldValues, TOut extends FieldValues>({
  control,
  name,
  label,
  hint,
  secureTextEntry,
  className,
  ...inputProps
}: FormInputProps<T, TOut>) {
  const [revealed, setRevealed] = useState(false)

  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field label={label} hint={hint} error={fieldState.error?.message}>
          <View className="justify-center">
            <Input
              ref={field.ref}
              value={field.value as string}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              invalid={Boolean(fieldState.error)}
              aria-label={label}
              secureTextEntry={secureTextEntry && !revealed}
              className={cn(secureTextEntry && 'pr-20', className)}
              {...inputProps}
            />
            {secureTextEntry ? (
              <Pressable
                role="button"
                aria-label={revealed ? 'Hide password' : 'Show password'}
                hitSlop={8}
                onPress={() => setRevealed((r) => !r)}
                className="absolute right-2 h-10 justify-center rounded-md px-3 active:opacity-70"
              >
                <Text className="text-link text-sm font-medium">{revealed ? 'Hide' : 'Show'}</Text>
              </Pressable>
            ) : null}
          </View>
        </Field>
      )}
    />
  )
}
