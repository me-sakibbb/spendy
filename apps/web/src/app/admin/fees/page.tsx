'use client'

import {
  describeFeePreset,
  FEE_PRESET_KINDS,
  feePresetFormSchema,
  formatMoney,
  fromFeePresetRule,
  moveId,
  parseAmount,
  toFeePresetRule,
  transferFee,
  type FeePresetKind,
  type FeePresetTierForm,
} from '@spendy/core'
import { Icon } from '@spendy/ui'
import { useMemo, useState } from 'react'

import {
  useAdminAssets,
  useAdminFeePresets,
  useAdminTemplates,
  useDeleteFeePreset,
  useReorderFeePresets,
  useSaveFeePreset,
  useToggleFeePresetActive,
  type AdminFeePreset,
} from '@/components/admin/hooks'
import {
  AdminButton,
  AdminField,
  AdminInput,
  AdminPageHeader,
  AdminSelect,
  AdminToggle,
  Badge,
  ConfirmModal,
  EmptyState,
  SlideOver,
} from '@/components/admin/ui'

type FeeFormState = {
  id?: string
  templateId: string | null
  name: string
  asset: string
  kind: FeePresetKind
  active: boolean
  fixedAmount: string
  percent: string
  minAmount: string
  maxAmount: string
  tiers: FeePresetTierForm[]
}

const DEFAULT_FORM: FeeFormState = {
  templateId: null,
  name: '',
  asset: 'BDT',
  kind: 'percent',
  active: true,
  fixedAmount: '',
  percent: '1.85',
  minAmount: '',
  maxAmount: '',
  tiers: [{ upTo: '', mode: 'amount', value: '' }],
}

const KIND_LABELS: Record<FeePresetKind, string> = {
  fixed: 'Fixed',
  percent: 'Percent',
  tiered: 'Tiered',
}

/** Fee presets catalog management (F31). Route /admin/fees. */
export default function AdminFeesPage() {
  const presets = useAdminFeePresets()
  const templates = useAdminTemplates()
  const assets = useAdminAssets()
  const savePreset = useSaveFeePreset()
  const toggleActive = useToggleFeePresetActive()
  const reorderPresets = useReorderFeePresets()
  const deletePreset = useDeleteFeePreset()

  const [templateFilter, setTemplateFilter] = useState<string>('all')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [form, setForm] = useState<FeeFormState>(DEFAULT_FORM)
  const [sampleAmount, setSampleAmount] = useState('1000')
  const [formError, setFormError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<AdminFeePreset | null>(null)
  const [banner, setBanner] = useState<string | null>(null)

  const templateById = useMemo(
    () => new Map((templates.data ?? []).map((t) => [t.id, t])),
    [templates.data],
  )
  const scaleByAsset = useMemo(
    () => new Map((assets.data ?? []).map((a) => [a.code, a.scale])),
    [assets.data],
  )

  const visiblePresets = useMemo(() => {
    const all = presets.data ?? []
    if (templateFilter === 'all') return all
    if (templateFilter === 'global') return all.filter((p) => !p.template_id)
    return all.filter((p) => p.template_id === templateFilter)
  }, [presets.data, templateFilter])

  const currentScale = scaleByAsset.get(form.asset) ?? 2

  const simulatedFee = useMemo(() => {
    const built = toFeePresetRule(form, currentScale)
    if (!built.ok) return { error: built.error, formatted: null }
    const minor = parseAmount(sampleAmount, currentScale)
    if (minor === null) return { error: null, formatted: null }
    const fee = transferFee(minor, built.rule)
    return { error: null, formatted: formatMoney(fee, form.asset, currentScale) }
  }, [form, currentScale, sampleAmount])

  function openNew() {
    setForm({
      ...DEFAULT_FORM,
      templateId: templateFilter !== 'all' && templateFilter !== 'global' ? templateFilter : null,
    })
    setSampleAmount('1000')
    setFormError(null)
    setDrawerOpen(true)
  }

  function openEdit(preset: AdminFeePreset) {
    const scale = scaleByAsset.get(preset.asset) ?? 2
    const ruleFields = fromFeePresetRule(preset.rule, scale)
    setForm({
      id: preset.id,
      templateId: preset.template_id,
      name: preset.name,
      asset: preset.asset,
      active: preset.active,
      ...ruleFields,
    })
    setSampleAmount('1000')
    setFormError(null)
    setDrawerOpen(true)
  }

  async function handleSave() {
    const base = feePresetFormSchema.safeParse(form)
    if (!base.success) {
      setFormError(base.error.issues[0]?.message ?? 'Check the fields and try again')
      return
    }
    const built = toFeePresetRule(base.data, currentScale)
    if (!built.ok) {
      setFormError(built.error)
      return
    }
    setFormError(null)
    try {
      await savePreset.mutateAsync({
        id: form.id,
        templateId: base.data.templateId,
        name: base.data.name,
        asset: base.data.asset,
        active: base.data.active,
        rule: built.rule,
      })
      setDrawerOpen(false)
      setBanner(form.id ? `Updated "${base.data.name}"` : `Created "${base.data.name}"`)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save fee preset')
    }
  }

  function handleMove(id: string, offset: -1 | 1) {
    const ids = moveId(
      visiblePresets.map((p) => p.id),
      id,
      offset,
    )
    if (ids) reorderPresets.mutate(ids)
  }

  async function handleDelete() {
    if (!deleting) return
    try {
      await deletePreset.mutateAsync(deleting.id)
      setBanner(`Deleted "${deleting.name}"`)
      setDeleting(null)
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to delete fee preset')
      setDeleting(null)
    }
  }

  function updateTier(index: number, patch: Partial<FeePresetTierForm>) {
    setForm((prev) => ({
      ...prev,
      tiers: prev.tiers.map((t, i) => (i === index ? { ...t, ...patch } : t)),
    }))
  }

  function addTier() {
    setForm((prev) => ({
      ...prev,
      tiers: [...prev.tiers, { upTo: '', mode: 'amount', value: '' }],
    }))
  }

  function removeTier(index: number) {
    setForm((prev) => ({
      ...prev,
      tiers: prev.tiers.filter((_, i) => i !== index),
    }))
  }

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Fee presets"
        description="Transfer & cash-out fee rules suggested when users transfer from a matching account template (F17, F31)."
        action={
          <AdminButton onClick={openNew}>
            <Icon name="plus" size={16} />
            <span>New fee preset</span>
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

      <div className="flex flex-wrap items-center gap-3">
        <div className="w-64">
          <AdminSelect
            aria-label="Filter by template"
            value={templateFilter}
            onChange={(e) => setTemplateFilter(e.target.value)}
          >
            <option value="all">All templates ({presets.data?.length ?? 0})</option>
            <option value="global">Global (any template)</option>
            {(templates.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </AdminSelect>
        </div>
      </div>

      {presets.isPending ? (
        <div className="bg-card border-border text-muted-foreground rounded-xl border p-8 text-center text-sm">
          Loading fee presets…
        </div>
      ) : presets.isError ? (
        <div className="bg-card border-destructive/30 text-destructive rounded-xl border p-6 text-sm">
          Could not load fee presets.
        </div>
      ) : visiblePresets.length === 0 ? (
        <EmptyState
          icon="receipt-text"
          title="No fee presets found"
          description="Add fixed, percentage, or tiered fee presets for transfers and cash-outs."
          action={<AdminButton onClick={openNew}>New fee preset</AdminButton>}
        />
      ) : (
        <div className="bg-card border-border overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-border text-muted-foreground border-b text-xs uppercase tracking-wider">
                <th className="px-4 py-3 font-semibold">Preset</th>
                <th className="px-4 py-3 font-semibold">Template</th>
                <th className="px-4 py-3 font-semibold">Rule</th>
                <th className="px-4 py-3 font-semibold">Asset</th>
                <th className="px-4 py-3 font-semibold">Active</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {visiblePresets.map((p, index) => {
                const tmpl = p.template_id ? templateById.get(p.template_id) : null
                const scale = scaleByAsset.get(p.asset) ?? 2
                return (
                  <tr key={p.id} className="hover:bg-secondary/30 transition-colors">
                    <td className="text-foreground px-4 py-3 font-medium">{p.name}</td>
                    <td className="px-4 py-3">
                      {tmpl ? <Badge>{tmpl.name}</Badge> : <Badge variant="muted">Global</Badge>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Badge variant="primary">{KIND_LABELS[p.rule.kind]}</Badge>
                        <span className="text-muted-foreground tabular-nums">
                          {describeFeePreset(p.rule, p.asset, scale)}
                        </span>
                      </div>
                    </td>
                    <td className="text-muted-foreground px-4 py-3">{p.asset}</td>
                    <td className="px-4 py-3">
                      <AdminToggle
                        checked={p.active}
                        label={`Toggle ${p.name} active`}
                        disabled={toggleActive.isPending}
                        onChange={(active) => toggleActive.mutate({ id: p.id, active })}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <AdminButton
                          variant="ghost"
                          size="sm"
                          aria-label={`Move ${p.name} up`}
                          disabled={index === 0 || reorderPresets.isPending}
                          onClick={() => handleMove(p.id, -1)}
                        >
                          <Icon name="chevron-up" size={16} />
                        </AdminButton>
                        <AdminButton
                          variant="ghost"
                          size="sm"
                          aria-label={`Move ${p.name} down`}
                          disabled={index === visiblePresets.length - 1 || reorderPresets.isPending}
                          onClick={() => handleMove(p.id, 1)}
                        >
                          <Icon name="chevron-down" size={16} />
                        </AdminButton>
                        <AdminButton variant="ghost" size="sm" onClick={() => openEdit(p)}>
                          <Icon name="pencil" size={15} />
                          <span>Edit</span>
                        </AdminButton>
                        <AdminButton
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete ${p.name}`}
                          onClick={() => setDeleting(p)}
                        >
                          <Icon name="trash" size={15} className="text-destructive" />
                        </AdminButton>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <SlideOver
        open={drawerOpen}
        onClose={() => {
          if (!savePreset.isPending) setDrawerOpen(false)
        }}
        title={form.id ? 'Edit fee preset' : 'New fee preset'}
        subtitle="Enter amounts in major units (e.g. 5 for ৳5.00). Stored as exact minor units."
        footer={
          <>
            <AdminButton
              variant="secondary"
              disabled={savePreset.isPending}
              onClick={() => setDrawerOpen(false)}
            >
              Cancel
            </AdminButton>
            <AdminButton loading={savePreset.isPending} onClick={() => void handleSave()}>
              {form.id ? 'Save changes' : 'Create preset'}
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

          <AdminField label="Preset name">
            <AdminInput
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Cash out (agent)"
              maxLength={60}
            />
          </AdminField>

          <div className="grid grid-cols-2 gap-4">
            <AdminField label="Template">
              <AdminSelect
                value={form.templateId ?? ''}
                onChange={(e) =>
                  setForm((f) => ({ ...f, templateId: e.target.value ? e.target.value : null }))
                }
              >
                <option value="">Global (any template)</option>
                {(templates.data ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </AdminSelect>
            </AdminField>

            <AdminField label="Asset">
              <AdminSelect
                value={form.asset}
                onChange={(e) => setForm((f) => ({ ...f, asset: e.target.value }))}
              >
                {(assets.data ?? [{ code: 'BDT', name: 'Bangladeshi Taka' }]).map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code}
                  </option>
                ))}
              </AdminSelect>
            </AdminField>
          </div>

          <AdminField label="Rule type">
            <div className="bg-secondary grid grid-cols-3 gap-1 rounded-lg p-1">
              {FEE_PRESET_KINDS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, kind }))}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                    form.kind === kind
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {KIND_LABELS[kind]}
                </button>
              ))}
            </div>
          </AdminField>

          {form.kind === 'fixed' ? (
            <AdminField label={`Fixed fee (${form.asset})`} hint="Flat charge for any transfer.">
              <AdminInput
                value={form.fixedAmount}
                onChange={(e) => setForm((f) => ({ ...f, fixedAmount: e.target.value }))}
                placeholder="e.g. 5"
                inputMode="decimal"
                className="tabular-nums"
              />
            </AdminField>
          ) : null}

          {form.kind === 'percent' ? (
            <div className="flex flex-col gap-4">
              <AdminField
                label="Percentage (%)"
                hint="Exact decimal string up to 6 decimal places (e.g. 1.395)."
              >
                <AdminInput
                  value={form.percent}
                  onChange={(e) => setForm((f) => ({ ...f, percent: e.target.value }))}
                  placeholder="e.g. 1.85"
                  inputMode="decimal"
                  className="tabular-nums"
                />
              </AdminField>
              <div className="grid grid-cols-2 gap-4">
                <AdminField label={`Min fee (${form.asset})`} hint="Optional floor">
                  <AdminInput
                    value={form.minAmount}
                    onChange={(e) => setForm((f) => ({ ...f, minAmount: e.target.value }))}
                    placeholder="None"
                    inputMode="decimal"
                    className="tabular-nums"
                  />
                </AdminField>
                <AdminField label={`Max fee (${form.asset})`} hint="Optional cap">
                  <AdminInput
                    value={form.maxAmount}
                    onChange={(e) => setForm((f) => ({ ...f, maxAmount: e.target.value }))}
                    placeholder="None"
                    inputMode="decimal"
                    className="tabular-nums"
                  />
                </AdminField>
              </div>
            </div>
          ) : null}

          {form.kind === 'tiered' ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-foreground text-sm font-medium">Tiers</div>
                  <div className="text-muted-foreground text-xs">
                    Checked top-to-bottom. Leave &ldquo;Up to&rdquo; blank on the final catch-all
                    tier.
                  </div>
                </div>
                <AdminButton variant="secondary" size="sm" onClick={addTier}>
                  <Icon name="plus" size={14} />
                  <span>Add tier</span>
                </AdminButton>
              </div>

              {form.tiers.map((tier, idx) => (
                <div
                  key={idx}
                  className="bg-secondary/40 border-border grid grid-cols-12 items-end gap-2 rounded-lg border p-3"
                >
                  <div className="col-span-4">
                    <label className="text-muted-foreground text-[11px] font-medium">
                      Up to ({form.asset})
                    </label>
                    <AdminInput
                      value={tier.upTo}
                      onChange={(e) => updateTier(idx, { upTo: e.target.value })}
                      placeholder="Unlimited"
                      inputMode="decimal"
                      className="mt-1 h-9 tabular-nums"
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="text-muted-foreground text-[11px] font-medium">Mode</label>
                    <AdminSelect
                      value={tier.mode}
                      onChange={(e) =>
                        updateTier(idx, { mode: e.target.value as 'amount' | 'percent' })
                      }
                      className="mt-1 h-9"
                    >
                      <option value="amount">Flat</option>
                      <option value="percent">%</option>
                    </AdminSelect>
                  </div>
                  <div className="col-span-4">
                    <label className="text-muted-foreground text-[11px] font-medium">
                      {tier.mode === 'amount' ? `Fee (${form.asset})` : 'Percent (%)'}
                    </label>
                    <AdminInput
                      value={tier.value}
                      onChange={(e) => updateTier(idx, { value: e.target.value })}
                      placeholder={tier.mode === 'amount' ? '5' : '1.5'}
                      inputMode="decimal"
                      className="mt-1 h-9 tabular-nums"
                    />
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <button
                      type="button"
                      disabled={form.tiers.length <= 1}
                      onClick={() => removeTier(idx)}
                      aria-label={`Remove tier ${idx + 1}`}
                      className="text-muted-foreground hover:text-destructive flex h-9 w-8 items-center justify-center rounded-md disabled:opacity-30"
                    >
                      <Icon name="x" size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Live fee simulator */}
          <div className="bg-secondary/50 border-border rounded-xl border p-4">
            <div className="text-foreground text-xs font-semibold uppercase tracking-wider">
              Live fee calculator
            </div>
            <div className="mt-2 flex items-center gap-3">
              <div className="flex-1">
                <AdminInput
                  value={sampleAmount}
                  onChange={(e) => setSampleAmount(e.target.value)}
                  placeholder="1000"
                  inputMode="decimal"
                  aria-label="Sample transfer amount"
                  className="tabular-nums"
                />
              </div>
              <div className="text-right">
                <div className="text-muted-foreground text-[11px]">Computed fee</div>
                <div className="text-link text-base font-bold tabular-nums">
                  {simulatedFee.formatted ?? '—'}
                </div>
              </div>
            </div>
            {simulatedFee.error ? (
              <p className="text-muted-foreground mt-2 text-xs">{simulatedFee.error}</p>
            ) : null}
          </div>

          <div className="bg-secondary/50 border-border flex items-center justify-between rounded-lg border p-3.5">
            <div>
              <div className="text-foreground text-sm font-medium">Active preset</div>
              <div className="text-muted-foreground text-xs">
                Only active presets appear in the transfer fee picker.
              </div>
            </div>
            <AdminToggle
              checked={form.active}
              label="Active preset"
              onChange={(active) => setForm((f) => ({ ...f, active }))}
            />
          </div>
        </div>
      </SlideOver>

      <ConfirmModal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => void handleDelete()}
        loading={deletePreset.isPending}
        title={`Delete "${deleting?.name ?? ''}"?`}
        message="Existing transfer fee rows already in users' ledgers stay unchanged, but this preset will disappear from the transfer form."
        confirmLabel="Delete preset"
      />
    </div>
  )
}
