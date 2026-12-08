import {
  CATEGORY_COLORS,
  categoryFormSchema,
  uuidv7,
  type CategoryFormValues,
  type EntryKind,
} from '@spendy/core'
import { useMutation } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'

import type { Category } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useZodForm } from '../../lib/use-zod-form'
import { useLedger, useServices } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useCategories, useInvalidateCategories } from './hooks'

const NEW_CATEGORY_ICON = 'circle-ellipsis'

/**
 * Add (existing null) or edit a category (F14). Kind and parent are picked on create and fixed
 * after. Subcategories take their parent's color, so the color picker is only for top level.
 */
export function useCategoryEditor(kind: EntryKind, existing: Category | null) {
  const ledger = useLedger()
  const router = useAppRouter()
  const { randomBytes } = useServices()
  const categories = useCategories()
  const invalidate = useInvalidateCategories()

  const form = useZodForm(categoryFormSchema, {
    name: existing?.name ?? '',
    icon: existing?.icon ?? NEW_CATEGORY_ICON,
    color: existing?.color ?? CATEGORY_COLORS[0],
    parentId: existing?.parentId ?? null,
  })

  const parentId = form.watch('parentId')
  const parentOptions = useMemo(
    () => (categories.data?.groups[kind] ?? []).map((g) => g.parent),
    [categories.data, kind],
  )
  const parent = parentId ? categories.data?.byId.get(parentId) : undefined

  // A subcategory previews (and is saved with) its parent's color.
  useEffect(() => {
    if (parent && form.getValues('color') !== parent.color) form.setValue('color', parent.color)
  }, [parent, form])

  const canChangePlace =
    !existing || (existing.parentId !== null && !existing.systemKey)

  const save = useMutation({
    mutationFn: async (values: CategoryFormValues) => {
      if (existing) {
        await ledger.updateCategory(existing.id, values)
        if (canChangePlace && values.parentId !== existing.parentId) {
          await ledger.moveCategoryParent(existing.id, values.parentId)
        }
      } else {
        await ledger.createCategory({ id: uuidv7(randomBytes(10)), kind, ...values })
      }
    },
    onSuccess: async () => {
      await invalidate()
      router.back(ROUTES.categories)
    },
  })

  return {
    form,
    isNew: !existing,
    canChangePlace,
    parentId,
    parent,
    parentOptions,
    /** Only top-level categories pick a color. */
    showColor: !parent,
    pickParent: (id: string | null) => form.setValue('parentId', id),
    submit: () => void form.handleSubmit((values) => save.mutate(values))(),
    isSubmitting: save.isPending,
    error: save.error ? errorMessage(save.error) : null,
  }
}
