import {
  CATEGORY_COLORS,
  CATEGORY_ICONS,
  ENTRY_KIND_LABELS,
  isEntryKind,
  type EntryKind,
} from '@spendy/core'
import { Button, Chip, ConfirmDialog, Field, Icon, Screen, ScreenHeader, Text } from '@spendy/ui'
import { View } from 'react-native'

import { AppearanceFields } from '../../components/appearance-fields'
import { FormInput } from '../../components/form-input'
import type { Category } from '../../data/ledger'
import { useAppRouter, useRouteParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { FormError } from '../auth/components'
import { CategoryChip, CategoryRouteFallback } from './components'
import { useCategoryEditor } from './form-hooks'
import { useArchiveCategory, useCategories, useRouteCategory } from './hooks'

/** Add a category (F14). Route /categories/new/[kind] on both apps. */
export function NewCategoryScreen() {
  const kind = useRouteParam('kind')
  const categories = useCategories()
  const title = 'New category'

  if (!kind || !isEntryKind(kind) || !categories.data) {
    return (
      <CategoryRouteFallback
        title={title}
        isPending={Boolean(kind && isEntryKind(kind)) && categories.isPending}
        isError={categories.isError}
      />
    )
  }
  return <CategoryForm kind={kind} existing={null} />
}

/** Edit, archive or restore a category (F14). Route /categories/[id] on both apps. */
export function EditCategoryScreen() {
  const route = useRouteCategory()
  if (!route.category) {
    return (
      <CategoryRouteFallback
        title="Edit category"
        isPending={route.isPending}
        isError={route.isError}
      />
    )
  }
  return (
    <CategoryForm
      key={route.category.id}
      kind={route.category.kind}
      existing={route.category}
      liveChildren={route.children.length}
    />
  )
}

function CategoryForm({
  kind,
  existing,
  liveChildren = 0,
}: {
  kind: EntryKind
  existing: Category | null
  liveChildren?: number
}) {
  const router = useAppRouter()
  const editor = useCategoryEditor(kind, existing)
  const archive = useArchiveCategory(existing ?? undefined, liveChildren)
  const kindLabel = ENTRY_KIND_LABELS[kind].toLowerCase()

  return (
    <Screen
      className="gap-6"
      footer={
        <View className="gap-3">
          <FormError message={editor.error} />
          <Button size="lg" onPress={editor.submit} loading={editor.isSubmitting}>
            <Text>{editor.isNew ? 'Add category' : 'Save'}</Text>
          </Button>
        </View>
      }
    >
      <ScreenHeader
        title={editor.isNew ? `New ${kindLabel} category` : 'Edit category'}
        onBack={() =>
          router.back(existing?.archived ? ROUTES.categoriesArchived : ROUTES.categories)
        }
      />

      <FormInput control={editor.form.control} name="name" label="Name" />

      {editor.isNew ? (
        <Field
          label="Place"
          hint="Subcategories are optional and stay collapsed under their parent."
          error={editor.form.formState.errors.parentId?.message}
        >
          <View className="flex-row flex-wrap gap-2">
            <Chip
              label="Top level"
              selected={editor.parentId === null}
              onPress={() => editor.pickParent(null)}
            />
            {editor.parentOptions.map((parent) => (
              <CategoryChip
                key={parent.id}
                category={parent}
                selected={editor.parentId === parent.id}
                onPress={() => editor.pickParent(parent.id)}
              />
            ))}
          </View>
        </Field>
      ) : null}

      <AppearanceFields
        control={editor.form.control}
        icons={CATEGORY_ICONS}
        colors={editor.showColor ? CATEGORY_COLORS : undefined}
      />

      <Text className="text-muted-foreground text-sm">
        {editor.parent ? `Uses the color of ${editor.parent.name}. ` : ''}
        {editor.isNew
          ? "Type and place can't be changed later."
          : `${ENTRY_KIND_LABELS[kind]} ${editor.parent ? 'subcategory' : 'category'}. Type and place can't be changed.`}
      </Text>

      {existing ? (
        <View className="gap-3">
          <FormError message={archive.confirming ? null : archive.error} />
          {archive.canArchive ? (
            <Button
              variant="secondary"
              className="gap-2"
              onPress={archive.request}
              loading={existing.archived && archive.isPending}
            >
              <Icon
                name={existing.archived ? 'archive-restore' : 'archive'}
                size={20}
                className="text-secondary-foreground"
              />
              <Text>{existing.archived ? 'Restore' : 'Archive'}</Text>
            </Button>
          ) : (
            <Text className="text-muted-foreground text-sm">
              Spendy falls back to this category, so it can't be archived.
            </Text>
          )}
        </View>
      ) : null}

      <ConfirmDialog
        open={archive.confirming}
        title={`Archive ${existing?.name ?? 'category'}?`}
        message={archive.message}
        confirmLabel="Archive"
        loading={archive.isPending}
        onConfirm={archive.confirm}
        onCancel={archive.cancel}
      />
    </Screen>
  )
}
