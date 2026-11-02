import { AccountMark, cn, Field } from '@spendy/ui'
import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form'
import { Pressable, View } from 'react-native'

/**
 * Icon and color pickers bound to a form's `icon` and `color` fields (accounts, categories).
 * Without `colors` only the icon is picked, drawn in the form's current color (subcategories
 * take their parent's).
 */
export function AppearanceFields<T extends FieldValues, TOut extends FieldValues>({
  control,
  icons,
  colors,
}: {
  control: Control<T, unknown, TOut>
  icons: readonly string[]
  colors?: readonly string[]
}) {
  return (
    <Controller
      control={control}
      name={'color' as Path<T>}
      render={({ field: color }) => (
        <>
          <Controller
            control={control}
            name={'icon' as Path<T>}
            render={({ field: icon }) => (
              <IconPicker
                icons={icons}
                value={icon.value as string}
                color={color.value as string}
                onChange={icon.onChange}
              />
            )}
          />
          {colors ? (
            <ColorPicker colors={colors} value={color.value as string} onChange={color.onChange} />
          ) : null}
        </>
      )}
    />
  )
}

function IconPicker({
  icons,
  value,
  color,
  onChange,
}: {
  icons: readonly string[]
  value: string
  color: string
  onChange: (icon: string) => void
}) {
  return (
    <Field label="Icon">
      <View role="radiogroup" className="flex-row flex-wrap gap-2.5">
        {icons.map((icon) => (
          <Pressable
            key={icon}
            role="radio"
            aria-checked={value === icon}
            aria-label={icon}
            onPress={() => onChange(icon)}
            className={cn(
              'rounded-lg border-2 active:opacity-80',
              value === icon ? 'border-primary' : 'border-transparent',
            )}
          >
            <AccountMark icon={icon} color={color} className="h-11 w-11" />
          </Pressable>
        ))}
      </View>
    </Field>
  )
}

function ColorPicker({
  colors,
  value,
  onChange,
}: {
  colors: readonly string[]
  value: string
  onChange: (color: string) => void
}) {
  return (
    <Field label="Color">
      <View role="radiogroup" className="flex-row flex-wrap gap-2.5">
        {colors.map((color) => (
          <Pressable
            key={color}
            role="radio"
            aria-checked={value.toUpperCase() === color}
            aria-label={color}
            onPress={() => onChange(color)}
            className={cn(
              'h-11 w-11 items-center justify-center rounded-full border-2 active:opacity-80',
              value.toUpperCase() === color ? 'border-foreground' : 'border-transparent',
            )}
          >
            <View className="h-8 w-8 rounded-full" style={{ backgroundColor: color }} />
          </Pressable>
        ))}
      </View>
    </Field>
  )
}
