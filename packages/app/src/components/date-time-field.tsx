import { DateTimePickerAndroid } from '@react-native-community/datetimepicker'
import { APP_TIMEZONE } from '@spendy/core'
import { Field, Icon, Text } from '@spendy/ui'
import { Pressable } from 'react-native'

export type DateTimeFieldProps = {
  label: string
  value: Date
  onChange: (value: Date) => void
  /** `date` picks a day only; `datetime` asks for the day, then the time. */
  mode: 'date' | 'datetime'
  /** Text shown on the field, e.g. "Today, 2:05 PM" (formatted by the caller's hook). */
  displayValue: string
  maximumDate?: Date
  error?: string
}

/**
 * Date (and time) field: opens the Android system pickers in Dhaka time.
 * date-time-field.web.tsx renders a native browser input instead.
 */
export function DateTimeField({
  label,
  value,
  onChange,
  mode,
  displayValue,
  maximumDate,
  error,
}: DateTimeFieldProps) {
  function pickTime(day: Date) {
    DateTimePickerAndroid.open({
      value: day,
      mode: 'time',
      timeZoneName: APP_TIMEZONE,
      onValueChange: (_event, time) => {
        // A time later than now on today's date is clamped to now.
        onChange(maximumDate && time > maximumDate ? maximumDate : time)
      },
    })
  }

  function open() {
    DateTimePickerAndroid.open({
      value,
      mode: 'date',
      maximumDate,
      timeZoneName: APP_TIMEZONE,
      onValueChange: (_event, day) => (mode === 'datetime' ? pickTime(day) : onChange(day)),
    })
  }

  return (
    <Field label={label} error={error}>
      <Pressable
        role="button"
        aria-label={`${label}: ${displayValue}`}
        onPress={open}
        className="bg-secondary h-12 flex-row items-center gap-3 rounded-lg px-4 active:opacity-80"
      >
        <Icon name="calendar" size={18} className="text-muted-foreground" />
        <Text className="flex-1">{displayValue}</Text>
      </Pressable>
    </Field>
  )
}
