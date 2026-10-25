import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useForm, type DefaultValues, type FieldValues, type Resolver } from 'react-hook-form'
import type { z } from 'zod'

type FormSchema = z.ZodType<FieldValues, FieldValues>

/** react-hook-form validated by a packages/core Zod schema. */
export function useZodForm<S extends FormSchema>(
  schema: S,
  defaultValues: DefaultValues<z.input<S>>,
) {
  return useForm<z.input<S>, unknown, z.output<S>>({
    // zodResolver's overloads can't resolve a generic schema's input/output; this restates them.
    resolver: zodResolver(schema) as unknown as Resolver<z.input<S>, unknown, z.output<S>>,
    defaultValues,
  })
}

/**
 * A form whose submit runs `action` as a TanStack mutation: one place for pending state and the
 * error shown above the submit button.
 */
export function useFormAction<S extends FormSchema>(
  schema: S,
  defaultValues: DefaultValues<z.input<S>>,
  action: (values: z.output<S>) => Promise<void>,
) {
  const form = useZodForm(schema, defaultValues)
  const mutation = useMutation({ mutationFn: action })
  const submit = () =>
    void form.handleSubmit((values) => mutation.mutateAsync(values).catch(() => {}))()

  return { form, submit, isSubmitting: mutation.isPending, error: mutation.error }
}
