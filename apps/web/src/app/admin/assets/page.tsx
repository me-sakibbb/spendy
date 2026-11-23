'use client'

import { adminAssetFormSchema, formatRate } from '@spendy/core'
import { Icon } from '@spendy/ui'
import { useState } from 'react'

import {
  useAdminAssets,
  useAdminCryptoPrices,
  useDeleteAsset,
  useSaveAsset,
  type AdminAsset,
} from '@/components/admin/hooks'
import {
  AdminButton,
  AdminField,
  AdminInput,
  AdminPageHeader,
  AdminSelect,
  Badge,
  ConfirmModal,
  EmptyState,
  SlideOver,
} from '@/components/admin/ui'

type AssetFormState = {
  isEdit: boolean
  code: string
  name: string
  kind: 'fiat' | 'crypto' | 'stock'
  scale: string
  binanceSymbol: string
}

const DEFAULT_FORM: AssetFormState = {
  isEdit: false,
  code: '',
  name: '',
  kind: 'crypto',
  scale: '8',
  binanceSymbol: '',
}

const CORE_PROTECTED_CODES = new Set(['BDT', 'USD', 'USDT', 'BTC'])

/** Admin catalog management for supported currencies & Binance crypto coins (F31, F33). Route /admin/assets. */
export default function AdminAssetsPage() {
  const assets = useAdminAssets()
  const prices = useAdminCryptoPrices()
  const saveAsset = useSaveAsset()
  const deleteAsset = useDeleteAsset()

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [form, setForm] = useState<AssetFormState>(DEFAULT_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [verifyState, setVerifyState] = useState<{
    loading: boolean
    ok?: string
    error?: string
  }>({ loading: false })
  const [deleting, setDeleting] = useState<AdminAsset | null>(null)
  const [banner, setBanner] = useState<string | null>(null)

  function openNew() {
    setForm(DEFAULT_FORM)
    setFormError(null)
    setVerifyState({ loading: false })
    setDrawerOpen(true)
  }

  function openEdit(asset: AdminAsset) {
    setForm({
      isEdit: true,
      code: asset.code,
      name: asset.name,
      kind: asset.kind === 'fiat' ? 'fiat' : asset.kind === 'stock' ? 'stock' : 'crypto',
      scale: String(asset.scale),
      binanceSymbol: asset.binance_symbol ?? '',
    })
    setFormError(null)
    setVerifyState({ loading: false })
    setDrawerOpen(true)
  }

  async function handleVerifyBinance() {
    const symbol = form.binanceSymbol.trim().toUpperCase()
    if (!symbol) {
      setVerifyState({ loading: false, error: 'Enter a Binance symbol first (e.g. AVAXUSDT)' })
      return
    }
    setVerifyState({ loading: true })
    try {
      const res = await fetch(`/api/admin/assets/verify?symbol=${encodeURIComponent(symbol)}`)
      const body = (await res.json().catch(() => null)) as {
        symbol?: string
        price?: string
        error?: string
      } | null
      if (!res.ok || !body?.price) {
        setVerifyState({
          loading: false,
          error: body?.error ?? `Verification failed (${res.status})`,
        })
        return
      }
      setForm((prev) => ({ ...prev, binanceSymbol: body.symbol ?? symbol }))
      setVerifyState({
        loading: false,
        ok: `Verified ${body.symbol} · $${formatRate(body.price, 4)}`,
      })
      void prices.refetch()
    } catch (err) {
      setVerifyState({
        loading: false,
        error: err instanceof Error ? err.message : 'Failed to verify symbol',
      })
    }
  }

  async function handleSave() {
    const parsed = adminAssetFormSchema.safeParse({
      code: form.code,
      name: form.name,
      kind: form.kind,
      scale: Number(form.scale),
      binanceSymbol: form.binanceSymbol,
    })
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Check the fields and try again')
      return
    }
    setFormError(null)
    try {
      await saveAsset.mutateAsync({
        isEdit: form.isEdit,
        ...parsed.data,
      })
      setDrawerOpen(false)
      setBanner(
        form.isEdit
          ? `Updated ${parsed.data.code} (${parsed.data.name})`
          : `Added ${parsed.data.code} (${parsed.data.name})`,
      )
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save asset')
    }
  }

  async function handleDelete() {
    if (!deleting) return
    try {
      await deleteAsset.mutateAsync(deleting.code)
      setBanner(`Deleted ${deleting.code}`)
      setDeleting(null)
    } catch (err) {
      setBanner(
        err instanceof Error
          ? err.message
          : 'Could not delete asset (it may be referenced by existing accounts or transactions).',
      )
      setDeleting(null)
    }
  }

  const list = assets.data ?? []

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Coins & assets"
        description="Manage fiat currencies and supported Binance crypto pairs for live pricing and conversions."
        action={
          <AdminButton onClick={openNew}>
            <Icon name="plus" size={16} />
            <span>Add coin</span>
          </AdminButton>
        }
      />

      {banner ? (
        <div className="bg-primary/15 text-link flex items-center justify-between rounded-lg px-4 py-3 text-sm font-medium">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="opacity-70 hover:opacity-100"
          >
            <Icon name="x" size={16} />
          </button>
        </div>
      ) : null}

      {assets.isPending ? (
        <div className="text-muted-foreground py-12 text-center text-sm">Loading assets...</div>
      ) : list.length === 0 ? (
        <EmptyState
          icon="coins"
          title="No assets yet"
          description="Add fiat currencies or Binance crypto pairs to make them available in the app."
          action={
            <AdminButton onClick={openNew}>
              <Icon name="plus" size={16} />
              <span>Add coin</span>
            </AdminButton>
          }
        />
      ) : (
        <div className="bg-card border-border overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-border text-muted-foreground border-b text-xs uppercase tracking-wider">
                <th className="px-4 py-3 font-semibold">Code</th>
                <th className="px-4 py-3 font-semibold">Name</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold">Decimals</th>
                <th className="px-4 py-3 font-semibold">Binance pair</th>
                <th className="px-4 py-3 font-semibold">Cached price</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {list.map((asset) => {
                const priceRow = asset.binance_symbol
                  ? prices.data?.get(asset.binance_symbol)
                  : undefined
                const isProtected = CORE_PROTECTED_CODES.has(asset.code)
                return (
                  <tr key={asset.code} className="hover:bg-secondary/40 transition-colors">
                    <td className="px-4 py-3 font-semibold tabular-nums">{asset.code}</td>
                    <td className="px-4 py-3">{asset.name}</td>
                    <td className="px-4 py-3">
                      <Badge variant={asset.kind === 'crypto' ? 'primary' : 'default'}>
                        {asset.kind}
                      </Badge>
                    </td>
                    <td className="text-muted-foreground px-4 py-3 tabular-nums">{asset.scale}</td>
                    <td className="text-muted-foreground px-4 py-3 font-mono text-xs">
                      {asset.binance_symbol ?? '—'}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {asset.code === 'USDT' ? (
                        <span className="text-muted-foreground">$1.00 (pegged)</span>
                      ) : priceRow ? (
                        <span className="font-medium">${formatRate(priceRow.price_usdt, 4)}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1.5">
                        <AdminButton variant="secondary" size="sm" onClick={() => openEdit(asset)}>
                          Edit
                        </AdminButton>
                        {!isProtected ? (
                          <AdminButton
                            variant="destructive"
                            size="sm"
                            onClick={() => setDeleting(asset)}
                          >
                            Delete
                          </AdminButton>
                        ) : null}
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
        onClose={() => setDrawerOpen(false)}
        title={form.isEdit ? `Edit ${form.code}` : 'Add coin or asset'}
        subtitle="Crypto coins with a Binance USDT pair receive live cached prices every 5 minutes."
      >
        <div className="space-y-4">
          <AdminField label="Code" hint="2–10 uppercase letters or digits (e.g. AVAX, PEPE).">
            <AdminInput
              value={form.code}
              disabled={form.isEdit}
              placeholder="AVAX"
              onChange={(e) => {
                const code = e.target.value.toUpperCase()
                setForm((prev) => ({
                  ...prev,
                  code,
                  binanceSymbol:
                    !prev.isEdit && prev.kind === 'crypto' && !prev.binanceSymbol
                      ? `${code}USDT`
                      : prev.binanceSymbol,
                }))
              }}
            />
          </AdminField>

          <AdminField label="Display name">
            <AdminInput
              value={form.name}
              placeholder="Avalanche"
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            />
          </AdminField>

          <div className="grid grid-cols-2 gap-3">
            <AdminField label="Kind">
              <AdminSelect
                value={form.kind}
                disabled={form.isEdit}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    kind: e.target.value as 'fiat' | 'crypto' | 'stock',
                  }))
                }
              >
                <option value="crypto">Crypto</option>
                <option value="stock">Stock</option>
                <option value="fiat">Fiat</option>
              </AdminSelect>
            </AdminField>

            <AdminField label="Decimal scale (0–8)" hint="Crypto capped at 8 (T1).">
              <AdminInput
                type="number"
                min={0}
                max={8}
                value={form.scale}
                onChange={(e) => setForm((prev) => ({ ...prev, scale: e.target.value }))}
              />
            </AdminField>
          </div>

          {form.kind === 'crypto' ? (
            <AdminField
              label="Binance USDT symbol"
              hint="Click Verify to check Binance's spot API and seed the live price right away."
            >
              <div className="flex gap-2">
                <AdminInput
                  value={form.binanceSymbol}
                  placeholder="AVAXUSDT"
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, binanceSymbol: e.target.value.toUpperCase() }))
                    setVerifyState({ loading: false })
                  }}
                />
                <AdminButton
                  type="button"
                  variant="secondary"
                  disabled={verifyState.loading}
                  onClick={() => void handleVerifyBinance()}
                >
                  {verifyState.loading ? 'Checking...' : 'Verify'}
                </AdminButton>
              </div>
              {verifyState.ok ? (
                <p className="text-link mt-1.5 text-xs font-medium">{verifyState.ok}</p>
              ) : null}
              {verifyState.error ? (
                <p className="text-destructive mt-1.5 text-xs font-medium">{verifyState.error}</p>
              ) : null}
            </AdminField>
          ) : null}

          {formError ? (
            <div className="bg-destructive/10 text-destructive rounded-lg px-3 py-2 text-xs font-medium">
              {formError}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <AdminButton variant="secondary" onClick={() => setDrawerOpen(false)}>
              Cancel
            </AdminButton>
            <AdminButton disabled={saveAsset.isPending} onClick={() => void handleSave()}>
              {saveAsset.isPending ? 'Saving...' : form.isEdit ? 'Save changes' : 'Add asset'}
            </AdminButton>
          </div>
        </div>
      </SlideOver>

      <ConfirmModal
        open={deleting !== null}
        title={deleting ? `Delete ${deleting.code}?` : ''}
        message="This will fail if any user account or transaction already references this asset."
        confirmLabel="Delete"
        destructive
        loading={deleteAsset.isPending}
        onConfirm={() => void handleDelete()}
        onClose={() => setDeleting(null)}
      />
    </div>
  )
}
