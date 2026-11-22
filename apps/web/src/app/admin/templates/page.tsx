'use client'

import {
  ACCOUNT_COLORS,
  ACCOUNT_ICONS,
  ACCOUNT_TYPE_LABELS,
  ACCOUNT_TYPES,
  assetTemplateFormSchema,
  moveId,
  type AccountType,
} from '@spendy/core'
import { Icon } from '@spendy/ui'
import { useMemo, useState } from 'react'

import {
  useAdminAssets,
  useAdminFeePresets,
  useAdminTemplates,
  useDeleteTemplate,
  useReorderTemplates,
  useSaveTemplate,
  useToggleTemplateActive,
  type AdminTemplate,
} from '@/components/admin/hooks'
import {
  AdminButton,
  AdminField,
  AdminInput,
  AdminPageHeader,
  AdminSelect,
  AdminToggle,
  Badge,
  ColorPickerRow,
  ConfirmModal,
  EmptyState,
  IconPickerGrid,
  SlideOver,
} from '@/components/admin/ui'

type TemplateFormState = {
  id?: string
  name: string
  type: AccountType
  defaultAsset: string
  icon: string
  color: string
  active: boolean
}

const DEFAULT_FORM: TemplateFormState = {
  name: '',
  type: 'mobile_wallet',
  defaultAsset: 'BDT',
  icon: 'wallet',
  color: '#3DDC97',
  active: true,
}

/** Asset source templates catalog management (F31). Route /admin/templates. */
export default function AdminTemplatesPage() {
  const templates = useAdminTemplates()
  const feePresets = useAdminFeePresets()
  const assets = useAdminAssets()
  const saveTemplate = useSaveTemplate()
  const toggleActive = useToggleTemplateActive()
  const reorderTemplates = useReorderTemplates()
  const deleteTemplate = useDeleteTemplate()

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [form, setForm] = useState<TemplateFormState>(DEFAULT_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<AdminTemplate | null>(null)
  const [banner, setBanner] = useState<string | null>(null)

  const presetCountByTemplate = useMemo(() => {
    const counts = new Map<string, number>()
    for (const p of feePresets.data ?? []) {
      if (p.template_id) {
        counts.set(p.template_id, (counts.get(p.template_id) ?? 0) + 1)
      }
    }
    return counts
  }, [feePresets.data])

  function openNew() {
    setForm(DEFAULT_FORM)
    setFormError(null)
    setDrawerOpen(true)
  }

  function openEdit(t: AdminTemplate) {
    setForm({
      id: t.id,
      name: t.name,
      type: t.type as AccountType,
      defaultAsset: t.default_asset,
      icon: t.icon,
      color: t.color,
      active: t.active,
    })
    setFormError(null)
    setDrawerOpen(true)
  }

  async function handleSave() {
    const parsed = assetTemplateFormSchema.safeParse(form)
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Check the fields and try again')
      return
    }
    setFormError(null)
    try {
      await saveTemplate.mutateAsync({ id: form.id, ...parsed.data })
      setDrawerOpen(false)
      setBanner(form.id ? `Updated "${parsed.data.name}"` : `Created "${parsed.data.name}"`)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save template')
    }
  }

  function handleMove(id: string, offset: -1 | 1) {
    const list = templates.data ?? []
    const nextIds = moveId(
      list.map((t) => t.id),
      id,
      offset,
    )
    if (nextIds) reorderTemplates.mutate(nextIds)
  }

  async function handleDelete() {
    if (!deleting) return
    try {
      await deleteTemplate.mutateAsync(deleting.id)
      setBanner(`Deleted "${deleting.name}"`)
      setDeleting(null)
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to delete template')
      setDeleting(null)
    }
  }

  const rows = templates.data ?? []

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Asset templates"
        description="Catalog templates shown when users add accounts or finish onboarding (F7, F31)."
        action={
          <AdminButton onClick={openNew}>
            <Icon name="plus" size={16} />
            <span>New template</span>
          </AdminButton>
        }
      />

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

      {templates.isPending ? (
        <div className="bg-card border-border text-muted-foreground rounded-xl border p-8 text-center text-sm">
          Loading asset templates…
        </div>
      ) : templates.isError ? (
        <div className="bg-card border-destructive/30 text-destructive rounded-xl border p-6 text-sm">
          Could not load asset templates.
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon="wallet"
          title="No asset templates yet"
          description="Create templates like bKash, Nagad, or Bank account so users can set up accounts in one tap."
          action={<AdminButton onClick={openNew}>New template</AdminButton>}
        />
      ) : (
        <div className="bg-card border-border overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-border text-muted-foreground border-b text-xs uppercase tracking-wider">
                <th className="px-4 py-3 font-semibold">Template</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold">Default asset</th>
                <th className="px-4 py-3 font-semibold">Fee presets</th>
                <th className="px-4 py-3 font-semibold">Active</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {rows.map((t, index) => (
                <tr key={t.id} className="hover:bg-secondary/30 transition-colors">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                        style={{ backgroundColor: `${t.color}22` }}
                      >
                        <Icon name={t.icon} size={18} color={t.color} />
                      </div>
                      <span className="text-foreground font-medium">{t.name}</span>
                    </div>
                  </td>
                  <td className="text-muted-foreground px-4 py-3">
                    {ACCOUNT_TYPE_LABELS[t.type as AccountType] ?? t.type}
                  </td>
                  <td className="px-4 py-3">
                    <Badge>{t.default_asset}</Badge>
                  </td>
                  <td className="text-muted-foreground px-4 py-3 tabular-nums">
                    {presetCountByTemplate.get(t.id) ?? 0}
                  </td>
                  <td className="px-4 py-3">
                    <AdminToggle
                      checked={t.active}
                      label={`Toggle ${t.name} active`}
                      disabled={toggleActive.isPending}
                      onChange={(active) => toggleActive.mutate({ id: t.id, active })}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <AdminButton
                        variant="ghost"
                        size="sm"
                        aria-label={`Move ${t.name} up`}
                        disabled={index === 0 || reorderTemplates.isPending}
                        onClick={() => handleMove(t.id, -1)}
                      >
                        <Icon name="chevron-up" size={16} />
                      </AdminButton>
                      <AdminButton
                        variant="ghost"
                        size="sm"
                        aria-label={`Move ${t.name} down`}
                        disabled={index === rows.length - 1 || reorderTemplates.isPending}
                        onClick={() => handleMove(t.id, 1)}
                      >
                        <Icon name="chevron-down" size={16} />
                      </AdminButton>
                      <AdminButton variant="ghost" size="sm" onClick={() => openEdit(t)}>
                        <Icon name="pencil" size={15} />
                        <span>Edit</span>
                      </AdminButton>
                      <AdminButton
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete ${t.name}`}
                        onClick={() => setDeleting(t)}
                      >
                        <Icon name="trash" size={15} className="text-destructive" />
                      </AdminButton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <SlideOver
        open={drawerOpen}
        onClose={() => {
          if (!saveTemplate.isPending) setDrawerOpen(false)
        }}
        title={form.id ? 'Edit asset template' : 'New asset template'}
        subtitle="Templates appear in onboarding and Add Account pickers when active."
        footer={
          <>
            <AdminButton
              variant="secondary"
              disabled={saveTemplate.isPending}
              onClick={() => setDrawerOpen(false)}
            >
              Cancel
            </AdminButton>
            <AdminButton loading={saveTemplate.isPending} onClick={() => void handleSave()}>
              {form.id ? 'Save changes' : 'Create template'}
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

          <AdminField label="Template name">
            <AdminInput
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. bKash, City Bank, Upay"
              maxLength={60}
            />
          </AdminField>

          <div className="grid grid-cols-2 gap-4">
            <AdminField label="Account type">
              <AdminSelect
                value={form.type}
                onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as AccountType }))}
              >
                {ACCOUNT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {ACCOUNT_TYPE_LABELS[type]}
                  </option>
                ))}
              </AdminSelect>
            </AdminField>

            <AdminField label="Default asset">
              <AdminSelect
                value={form.defaultAsset}
                onChange={(e) => setForm((f) => ({ ...f, defaultAsset: e.target.value }))}
              >
                {(assets.data ?? [{ code: 'BDT', name: 'Bangladeshi Taka' }]).map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </AdminSelect>
            </AdminField>
          </div>

          <AdminField label="Color">
            <ColorPickerRow
              colors={ACCOUNT_COLORS}
              value={form.color}
              onChange={(color) => setForm((f) => ({ ...f, color }))}
            />
          </AdminField>

          <AdminField label="Icon">
            <IconPickerGrid
              icons={ACCOUNT_ICONS}
              value={form.icon}
              color={form.color}
              onChange={(icon) => setForm((f) => ({ ...f, icon }))}
            />
          </AdminField>

          <div className="bg-secondary/50 border-border flex items-center justify-between rounded-lg border p-3.5">
            <div>
              <div className="text-foreground text-sm font-medium">Active in catalog</div>
              <div className="text-muted-foreground text-xs">
                Inactive templates stay hidden from new account pickers without affecting existing
                accounts.
              </div>
            </div>
            <AdminToggle
              checked={form.active}
              label="Active in catalog"
              onChange={(active) => setForm((f) => ({ ...f, active }))}
            />
          </div>
        </div>
      </SlideOver>

      <ConfirmModal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => void handleDelete()}
        loading={deleteTemplate.isPending}
        title={`Delete "${deleting?.name ?? ''}"?`}
        message="Existing user accounts keep working (their template link becomes empty), but any fee presets attached to this template will also be deleted. Consider toggling Active off instead if you want to keep fee history."
        confirmLabel="Delete template"
      />
    </div>
  )
}
