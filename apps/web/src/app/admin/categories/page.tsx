'use client'

import {
  CATEGORY_COLORS,
  CATEGORY_ICONS,
  defaultCategoryFormSchema,
  ENTRY_KIND_LABELS,
  ENTRY_KINDS,
  moveId,
  type EntryKind,
} from '@spendy/core'
import { Icon } from '@spendy/ui'
import { useMemo, useState } from 'react'

import {
  useAdminDefaultCategories,
  useDeleteDefaultCategory,
  useReorderDefaultCategories,
  useSaveDefaultCategory,
  type AdminDefaultCategory,
} from '@/components/admin/hooks'
import {
  AdminButton,
  AdminField,
  AdminInput,
  AdminPageHeader,
  AdminSelect,
  Badge,
  ColorPickerRow,
  ConfirmModal,
  EmptyState,
  IconPickerGrid,
  SlideOver,
} from '@/components/admin/ui'

type CategoryFormState = {
  id?: string
  kind: EntryKind
  parentId: string | null
  name: string
  icon: string
  color: string
  hasChildren: boolean
}

const DEFAULT_FORM: CategoryFormState = {
  kind: 'expense',
  parentId: null,
  name: '',
  icon: 'utensils',
  color: '#F97316',
  hasChildren: false,
}

/** Default categories catalog management (F31). Route /admin/categories. */
export default function AdminCategoriesPage() {
  const categories = useAdminDefaultCategories()
  const saveCategory = useSaveDefaultCategory()
  const reorderCategories = useReorderDefaultCategories()
  const deleteCategory = useDeleteDefaultCategory()

  const [kindTab, setKindTab] = useState<EntryKind>('expense')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [form, setForm] = useState<CategoryFormState>(DEFAULT_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<AdminDefaultCategory | null>(null)
  const [banner, setBanner] = useState<string | null>(null)

  const { parents, childrenByParent } = useMemo(() => {
    const rows = (categories.data ?? []).filter((c) => c.kind === kindTab)
    const top = rows
      .filter((c) => !c.parent_id)
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
    const byParent = new Map<string, AdminDefaultCategory[]>()
    for (const c of rows) {
      if (!c.parent_id) continue
      const list = byParent.get(c.parent_id) ?? []
      list.push(c)
      byParent.set(c.parent_id, list)
    }
    for (const list of byParent.values()) {
      list.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
    }
    return { parents: top, childrenByParent: byParent }
  }, [categories.data, kindTab])

  const parentsForFormKind = useMemo(() => {
    return (categories.data ?? [])
      .filter((c) => c.kind === form.kind && !c.parent_id && c.id !== form.id)
      .sort((a, b) => a.sort_order - b.sort_order)
  }, [categories.data, form.kind, form.id])

  const selectedParentColor = useMemo(() => {
    if (!form.parentId) return null
    return (categories.data ?? []).find((c) => c.id === form.parentId)?.color ?? null
  }, [categories.data, form.parentId])

  function openNew(parent?: AdminDefaultCategory) {
    setForm({
      kind: parent ? (parent.kind as EntryKind) : kindTab,
      parentId: parent?.id ?? null,
      name: '',
      icon: parent ? parent.icon : 'utensils',
      color: parent ? parent.color : CATEGORY_COLORS[0],
      hasChildren: false,
    })
    setFormError(null)
    setDrawerOpen(true)
  }

  function openEdit(c: AdminDefaultCategory) {
    const hasChildren = (childrenByParent.get(c.id)?.length ?? 0) > 0
    setForm({
      id: c.id,
      kind: c.kind as EntryKind,
      parentId: c.parent_id,
      name: c.name,
      icon: c.icon,
      color: c.color,
      hasChildren,
    })
    setFormError(null)
    setDrawerOpen(true)
  }

  async function handleSave() {
    const effectiveColor = selectedParentColor ?? form.color
    const parsed = defaultCategoryFormSchema.safeParse({
      kind: form.kind,
      parentId: form.parentId,
      name: form.name,
      icon: form.icon,
      color: effectiveColor,
    })
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Check the fields and try again')
      return
    }
    setFormError(null)
    try {
      await saveCategory.mutateAsync({ id: form.id, ...parsed.data })
      setDrawerOpen(false)
      setBanner(form.id ? `Updated "${parsed.data.name}"` : `Created "${parsed.data.name}"`)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save category')
    }
  }

  function moveSibling(list: AdminDefaultCategory[], id: string, offset: -1 | 1) {
    const nextIds = moveId(
      list.map((c) => c.id),
      id,
      offset,
    )
    if (nextIds) reorderCategories.mutate(nextIds)
  }

  async function handleDelete() {
    if (!deleting) return
    try {
      await deleteCategory.mutateAsync(deleting.id)
      setBanner(`Deleted "${deleting.name}"`)
      setDeleting(null)
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to delete category')
      setDeleting(null)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Default categories"
        description="Starter expense and income categories shipped to every new user (F13, F31)."
        action={
          <AdminButton onClick={() => openNew()}>
            <Icon name="plus" size={16} />
            <span>New category</span>
          </AdminButton>
        }
      />

      <div className="bg-secondary/60 border-border text-muted-foreground flex items-start gap-3 rounded-xl border px-4 py-3 text-xs leading-relaxed">
        <Icon name="alert-circle" size={16} className="text-link mt-0.5 shrink-0" />
        <span>
          Edits here apply to <strong className="text-foreground">new sign-ups</strong> and users
          who run <strong className="text-foreground">Reset all data</strong>. Existing users&apos;
          customized categories are never overwritten. System categories (
          <code className="text-foreground">fees</code>,{' '}
          <code className="text-foreground">other</code>,{' '}
          <code className="text-foreground">income_other</code>) can be edited but cannot be
          deleted.
        </span>
      </div>

      {banner ? (
        <div className="bg-primary/10 border-primary/30 text-foreground flex items-center justify-between rounded-lg border px-4 py-2.5 text-sm">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-muted-foreground hover:text-foreground text-xs"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="bg-secondary inline-flex w-fit rounded-lg p-1">
        {ENTRY_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => setKindTab(kind)}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold transition-colors ${
              kindTab === kind
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {ENTRY_KIND_LABELS[kind]}
          </button>
        ))}
      </div>

      {categories.isPending ? (
        <div className="bg-card border-border text-muted-foreground rounded-xl border p-8 text-center text-sm">
          Loading default categories…
        </div>
      ) : categories.isError ? (
        <div className="bg-card border-destructive/30 text-destructive rounded-xl border p-6 text-sm">
          Could not load default categories.
        </div>
      ) : parents.length === 0 ? (
        <EmptyState
          icon="tag"
          title={`No ${kindTab} categories`}
          description="Add top-level categories and optional subcategories."
          action={<AdminButton onClick={() => openNew()}>New category</AdminButton>}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {parents.map((parent, pIdx) => {
            const children = childrenByParent.get(parent.id) ?? []
            return (
              <div
                key={parent.id}
                className="bg-card border-border overflow-hidden rounded-xl border"
              >
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                      style={{ backgroundColor: `${parent.color}22` }}
                    >
                      <Icon name={parent.icon} size={18} color={parent.color} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-foreground truncate font-medium">{parent.name}</span>
                        {parent.system_key ? (
                          <Badge variant="primary">System: {parent.system_key}</Badge>
                        ) : null}
                        {children.length > 0 ? (
                          <span className="text-muted-foreground text-xs">
                            {children.length}{' '}
                            {children.length === 1 ? 'subcategory' : 'subcategories'}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <AdminButton
                      variant="ghost"
                      size="sm"
                      onClick={() => openNew(parent)}
                      title="Add subcategory"
                    >
                      <Icon name="plus" size={14} />
                      <span className="hidden sm:inline">Sub</span>
                    </AdminButton>
                    <AdminButton
                      variant="ghost"
                      size="sm"
                      aria-label={`Move ${parent.name} up`}
                      disabled={pIdx === 0 || reorderCategories.isPending}
                      onClick={() => moveSibling(parents, parent.id, -1)}
                    >
                      <Icon name="chevron-up" size={16} />
                    </AdminButton>
                    <AdminButton
                      variant="ghost"
                      size="sm"
                      aria-label={`Move ${parent.name} down`}
                      disabled={pIdx === parents.length - 1 || reorderCategories.isPending}
                      onClick={() => moveSibling(parents, parent.id, 1)}
                    >
                      <Icon name="chevron-down" size={16} />
                    </AdminButton>
                    <AdminButton variant="ghost" size="sm" onClick={() => openEdit(parent)}>
                      <Icon name="pencil" size={15} />
                    </AdminButton>
                    <AdminButton
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete ${parent.name}`}
                      disabled={Boolean(parent.system_key)}
                      title={
                        parent.system_key
                          ? 'System categories cannot be deleted'
                          : `Delete ${parent.name}`
                      }
                      onClick={() => setDeleting(parent)}
                    >
                      <Icon name="trash" size={15} className="text-destructive" />
                    </AdminButton>
                  </div>
                </div>

                {children.length > 0 ? (
                  <div className="border-border bg-secondary/20 divide-border divide-y border-t">
                    {children.map((child, cIdx) => (
                      <div
                        key={child.id}
                        className="flex items-center justify-between gap-3 py-2.5 pl-12 pr-4"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                            style={{ backgroundColor: `${child.color}22` }}
                          >
                            <Icon name={child.icon} size={15} color={child.color} />
                          </div>
                          <span className="text-foreground truncate text-sm">{child.name}</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <AdminButton
                            variant="ghost"
                            size="sm"
                            aria-label={`Move ${child.name} up`}
                            disabled={cIdx === 0 || reorderCategories.isPending}
                            onClick={() => moveSibling(children, child.id, -1)}
                          >
                            <Icon name="chevron-up" size={15} />
                          </AdminButton>
                          <AdminButton
                            variant="ghost"
                            size="sm"
                            aria-label={`Move ${child.name} down`}
                            disabled={cIdx === children.length - 1 || reorderCategories.isPending}
                            onClick={() => moveSibling(children, child.id, 1)}
                          >
                            <Icon name="chevron-down" size={15} />
                          </AdminButton>
                          <AdminButton variant="ghost" size="sm" onClick={() => openEdit(child)}>
                            <Icon name="pencil" size={14} />
                          </AdminButton>
                          <AdminButton
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete ${child.name}`}
                            onClick={() => setDeleting(child)}
                          >
                            <Icon name="trash" size={14} className="text-destructive" />
                          </AdminButton>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}

      <SlideOver
        open={drawerOpen}
        onClose={() => {
          if (!saveCategory.isPending) setDrawerOpen(false)
        }}
        title={form.id ? 'Edit default category' : 'New default category'}
        subtitle="Subcategories inherit their parent's color automatically."
        footer={
          <>
            <AdminButton
              variant="secondary"
              disabled={saveCategory.isPending}
              onClick={() => setDrawerOpen(false)}
            >
              Cancel
            </AdminButton>
            <AdminButton loading={saveCategory.isPending} onClick={() => void handleSave()}>
              {form.id ? 'Save changes' : 'Create category'}
            </AdminButton>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          {formError ? (
            <div className="bg-destructive/10 border-destructive/30 text-destructive rounded-lg border px-3 py-2 text-xs">
              {formError}
            </div>
          ) : null}

          <AdminField label="Category name">
            <AdminInput
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Coffee, Tuition"
              maxLength={60}
            />
          </AdminField>

          <div className="grid grid-cols-2 gap-4">
            <AdminField
              label="Type"
              hint={form.hasChildren ? 'Has subcategories (locked)' : undefined}
            >
              <AdminSelect
                value={form.kind}
                disabled={form.hasChildren}
                onChange={(e) =>
                  setForm((f) => ({ ...f, kind: e.target.value as EntryKind, parentId: null }))
                }
              >
                {ENTRY_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {ENTRY_KIND_LABELS[k]}
                  </option>
                ))}
              </AdminSelect>
            </AdminField>

            <AdminField
              label="Parent category"
              hint={form.hasChildren ? 'Has subcategories (locked)' : undefined}
            >
              <AdminSelect
                value={form.parentId ?? ''}
                disabled={form.hasChildren}
                onChange={(e) =>
                  setForm((f) => ({ ...f, parentId: e.target.value ? e.target.value : null }))
                }
              >
                <option value="">Top-level category</option>
                {parentsForFormKind.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </AdminSelect>
            </AdminField>
          </div>

          {selectedParentColor ? (
            <div className="bg-secondary/50 border-border text-muted-foreground flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs">
              <span
                className="h-4 w-4 rounded-full"
                style={{ backgroundColor: selectedParentColor }}
              />
              <span>Color inherited from parent category.</span>
            </div>
          ) : (
            <AdminField label="Color">
              <ColorPickerRow
                colors={CATEGORY_COLORS}
                value={form.color}
                onChange={(color) => setForm((f) => ({ ...f, color }))}
              />
            </AdminField>
          )}

          <AdminField label="Icon">
            <IconPickerGrid
              icons={CATEGORY_ICONS}
              value={form.icon}
              color={selectedParentColor ?? form.color}
              onChange={(icon) => setForm((f) => ({ ...f, icon }))}
            />
          </AdminField>
        </div>
      </SlideOver>

      <ConfirmModal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => void handleDelete()}
        loading={deleteCategory.isPending}
        title={`Delete "${deleting?.name ?? ''}"?`}
        message={
          deleting && (childrenByParent.get(deleting.id)?.length ?? 0) > 0
            ? 'Deleting this parent default category also removes its subcategories from the starter catalog. Existing users keep their own copies.'
            : 'This removes the category from the starter catalog for future sign-ups. Existing users keep their own copies.'
        }
        confirmLabel="Delete category"
      />
    </div>
  )
}
