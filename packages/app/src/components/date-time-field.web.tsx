import { dayKey, dayStart, fromDhakaInput, toDhakaInput, type DayKey } from '@spendy/core'
import { Field } from '@spendy/ui'

import type { DateTimeFieldProps } from './date-time-field'

/** Web side of DateTimeField: the browser's date/datetime-local input, in Dhaka time. */
export function DateTimeField({
  label,
  value,
  onChange,
  mode,
  maximumDate,
  error,
}: DateTimeFieldProps) {
  const toInput = (at: Date) => (mode === 'date' ? dayKey(at) : toDhakaInput(at))

  return (
    <Field label={label} error={error}>
      <input
        type={mode === 'date' ? 'date' : 'datetime-local'}
        aria-label={label}
        value={toInput(value)}
        max={maximumDate ? toInput(maximumDate) : undefined}
        onChange={(event) => {
          const raw = event.target.value
          const next =
            mode === 'date'
              ? /^\d{4}-\d{2}-\d{2}$/.test(raw)
                ? dayStart(raw as DayKey)
                : null
              : fromDhakaInput(raw)
          if (next) onChange(maximumDate && next > maximumDate ? maximumDate : next)
        }}
        className="bg-secondary text-foreground focus:border-ring h-12 rounded-lg border border-transparent px-4 font-sans text-base outline-none"
      />
    </Field>
  )
}

export type { DateTimeFieldProps }
