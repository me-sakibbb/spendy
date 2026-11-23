'use client'

import { useSupabase } from '@spendy/app'
import {
  feePresetRuleSchema,
  type AccountType,
  type AdminSupportAction,
  type AdminUserAction,
  type EntryKind,
  type FeePresetRule,
} from '@spendy/core'
import type { Tables } from '@spendy/supabase'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import type {
  AdminAllowedEmailsResponse,
  AdminUserRecord,
  AdminUsersResponse,
} from '@/lib/admin/types'

export type AdminAsset = Tables<'assets'>
export type AdminTemplate = Tables<'asset_templates'>
export type AdminFeePreset = Omit<Tables<'fee_presets'>, 'kind' | 'params'> & {
  rule: FeePresetRule
}
export type AdminDefaultCategory = Tables<'default_categories'>

const adminKeys = {
  assets: ['admin', 'assets'] as const,
  cryptoPrices: ['admin', 'crypto-prices'] as const,
  templates: ['admin', 'templates'] as const,
  feePresets: ['admin', 'fee-presets'] as const,
  defaultCategories: ['admin', 'default-categories'] as const,
  fxRate: ['admin', 'fx-rate'] as const,
  users: (params: Record<string, string | number>) => ['admin', 'users', params] as const,
  usersAll: ['admin', 'users'] as const,
  allowedEmails: ['admin', 'allowed-emails'] as const,
}

/** Supported currency/asset codes from `assets` table. */
export function useAdminAssets() {
  const supabase = useSupabase()
  return useQuery({
    queryKey: adminKeys.assets,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('assets').select('*').order('code')
      if (error) throw error
      return data
    },
  })
}

/** Cached Binance spot prices for the Admin Coins & Assets page (F33). */
export function useAdminCryptoPrices() {
  const supabase = useSupabase()
  return useQuery({
    queryKey: adminKeys.cryptoPrices,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crypto_prices')
        .select('symbol, price_usdt::text, fetched_at')
      if (error) throw error
      return new Map(data.map((p) => [p.symbol, p]))
    },
  })
}

export type SaveAssetInput = {
  isEdit: boolean
  code: string
  name: string
  kind: 'fiat' | 'crypto' | 'stock'
  scale: number
  binanceSymbol: string
}

export function useSaveAsset() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: SaveAssetInput) => {
      const binance_symbol = input.binanceSymbol.trim() ? input.binanceSymbol.trim() : null
      if (input.isEdit) {
        const { error } = await supabase
          .from('assets')
          .update({
            name: input.name,
            scale: input.scale,
            binance_symbol,
          })
          .eq('code', input.code)
        if (error) throw error
      } else {
        const { error } = await supabase.from('assets').insert({
          code: input.code,
          name: input.name,
          kind: input.kind,
          scale: input.scale,
          binance_symbol,
        })
        if (error) throw error
      }
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.assets }),
        queryClient.invalidateQueries({ queryKey: ['assets'] }),
        queryClient.invalidateQueries({ queryKey: ['rates'] }),
      ])
    },
  })
}

export function useDeleteAsset() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (code: string) => {
      const { error } = await supabase.from('assets').delete().eq('code', code)
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.assets }),
        queryClient.invalidateQueries({ queryKey: ['assets'] }),
      ])
    },
  })
}

/** Latest cached USD/BDT rate for the admin Overview screen. */
export function useAdminFxRate() {
  const supabase = useSupabase()
  return useQuery({
    queryKey: adminKeys.fxRate,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fx_rates')
        .select('base, quote, rate::text, source, fetched_at')
        .eq('base', 'USD')
        .eq('quote', 'BDT')
        .maybeSingle()
      if (error) throw error
      return data
    },
  })
}

// ---------------------------------------------------------------------------
// F31: Asset templates
// ---------------------------------------------------------------------------

export function useAdminTemplates() {
  const supabase = useSupabase()
  return useQuery({
    queryKey: adminKeys.templates,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('asset_templates')
        .select('*')
        .order('sort_order')
        .order('name')
      if (error) throw error
      return data
    },
  })
}

export type SaveTemplateInput = {
  id?: string
  name: string
  type: AccountType
  defaultAsset: string
  icon: string
  color: string
  active: boolean
}

export function useSaveTemplate() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: SaveTemplateInput) => {
      if (input.id) {
        const { error } = await supabase
          .from('asset_templates')
          .update({
            name: input.name,
            type: input.type,
            default_asset: input.defaultAsset,
            icon: input.icon,
            color: input.color,
            active: input.active,
          })
          .eq('id', input.id)
        if (error) throw error
      } else {
        const existing = queryClient.getQueryData<AdminTemplate[]>(adminKeys.templates) ?? []
        const maxSort = existing.reduce((m, t) => Math.max(m, t.sort_order), 0)
        const { error } = await supabase.from('asset_templates').insert({
          name: input.name,
          type: input.type,
          default_asset: input.defaultAsset,
          icon: input.icon,
          color: input.color,
          active: input.active,
          sort_order: maxSort + 10,
        })
        if (error) throw error
      }
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.templates }),
        queryClient.invalidateQueries({ queryKey: ['asset-templates'] }),
      ])
    },
  })
}

export function useToggleTemplateActive() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { error } = await supabase.from('asset_templates').update({ active }).eq('id', id)
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.templates }),
        queryClient.invalidateQueries({ queryKey: ['asset-templates'] }),
      ])
    },
  })
}

export function useReorderTemplates() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.rpc('reorder_asset_templates', { p_ids: ids })
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.templates }),
        queryClient.invalidateQueries({ queryKey: ['asset-templates'] }),
      ])
    },
  })
}

export function useDeleteTemplate() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('asset_templates').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.templates }),
        queryClient.invalidateQueries({ queryKey: adminKeys.feePresets }),
        queryClient.invalidateQueries({ queryKey: ['asset-templates'] }),
        queryClient.invalidateQueries({ queryKey: ['fee-presets'] }),
      ])
    },
  })
}

// ---------------------------------------------------------------------------
// F31: Fee presets
// ---------------------------------------------------------------------------

export function useAdminFeePresets() {
  const supabase = useSupabase()
  return useQuery({
    queryKey: adminKeys.feePresets,
    queryFn: async (): Promise<AdminFeePreset[]> => {
      const { data, error } = await supabase
        .from('fee_presets')
        .select('*')
        .order('sort_order')
        .order('name')
      if (error) throw error
      const result: AdminFeePreset[] = []
      for (const row of data) {
        const parsed = feePresetRuleSchema.safeParse({ kind: row.kind, params: row.params })
        if (!parsed.success) continue
        const { kind: _k, params: _p, ...rest } = row
        result.push({ ...rest, rule: parsed.data })
      }
      return result
    },
  })
}

export type SaveFeePresetInput = {
  id?: string
  templateId: string | null
  name: string
  asset: string
  active: boolean
  rule: FeePresetRule
}

export function useSaveFeePreset() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: SaveFeePresetInput) => {
      const payload = {
        template_id: input.templateId,
        name: input.name,
        asset: input.asset,
        active: input.active,
        kind: input.rule.kind,
        params: input.rule.params,
        updated_at: new Date().toISOString(),
      }
      if (input.id) {
        const { error } = await supabase.from('fee_presets').update(payload).eq('id', input.id)
        if (error) throw error
      } else {
        const existing = queryClient.getQueryData<AdminFeePreset[]>(adminKeys.feePresets) ?? []
        const maxSort = existing.reduce((m, p) => Math.max(m, p.sort_order), 0)
        const { error } = await supabase
          .from('fee_presets')
          .insert({ ...payload, sort_order: maxSort + 10 })
        if (error) throw error
      }
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.feePresets }),
        queryClient.invalidateQueries({ queryKey: ['fee-presets'] }),
      ])
    },
  })
}

export function useToggleFeePresetActive() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { error } = await supabase
        .from('fee_presets')
        .update({ active, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.feePresets }),
        queryClient.invalidateQueries({ queryKey: ['fee-presets'] }),
      ])
    },
  })
}

export function useReorderFeePresets() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.rpc('reorder_fee_presets', { p_ids: ids })
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.feePresets }),
        queryClient.invalidateQueries({ queryKey: ['fee-presets'] }),
      ])
    },
  })
}

export function useDeleteFeePreset() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('fee_presets').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.feePresets }),
        queryClient.invalidateQueries({ queryKey: ['fee-presets'] }),
      ])
    },
  })
}

// ---------------------------------------------------------------------------
// F31: Default categories
// ---------------------------------------------------------------------------

export function useAdminDefaultCategories() {
  const supabase = useSupabase()
  return useQuery({
    queryKey: adminKeys.defaultCategories,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('default_categories')
        .select('*')
        .order('sort_order')
        .order('name')
      if (error) throw error
      return data
    },
  })
}

export type SaveDefaultCategoryInput = {
  id?: string
  kind: EntryKind
  parentId: string | null
  name: string
  icon: string
  color: string
}

export function useSaveDefaultCategory() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: SaveDefaultCategoryInput) => {
      if (input.id) {
        const { error } = await supabase
          .from('default_categories')
          .update({
            kind: input.kind,
            parent_id: input.parentId,
            name: input.name,
            icon: input.icon,
            color: input.color,
          })
          .eq('id', input.id)
        if (error) throw error
      } else {
        const existing =
          queryClient.getQueryData<AdminDefaultCategory[]>(adminKeys.defaultCategories) ?? []
        const siblings = existing.filter(
          (c) => c.kind === input.kind && c.parent_id === input.parentId,
        )
        const maxSort = siblings.reduce((m, c) => Math.max(m, c.sort_order), 0)
        const { error } = await supabase.from('default_categories').insert({
          kind: input.kind,
          parent_id: input.parentId,
          name: input.name,
          icon: input.icon,
          color: input.color,
          sort_order: maxSort + 10,
        })
        if (error) throw error
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.defaultCategories })
    },
  })
}

export function useReorderDefaultCategories() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.rpc('reorder_default_categories', { p_ids: ids })
      if (error) throw error
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.defaultCategories })
    },
  })
}

export function useDeleteDefaultCategory() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('default_categories').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.defaultCategories })
    },
  })
}

// ---------------------------------------------------------------------------
// F32: Users and roles (via Next.js server route handlers)
// ---------------------------------------------------------------------------

async function parseApiError(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: string } | null
  return body?.error ?? `Request failed (${res.status})`
}

export function useAdminUsers(params: {
  q: string
  role: string
  status: string
  page: number
  perPage?: number
}) {
  const perPage = params.perPage ?? 25
  return useQuery({
    queryKey: adminKeys.users({ ...params, perPage }),
    queryFn: async (): Promise<AdminUsersResponse> => {
      const qs = new URLSearchParams({
        q: params.q,
        role: params.role,
        status: params.status,
        page: String(params.page),
        perPage: String(perPage),
      })
      const res = await fetch(`/api/admin/users?${qs.toString()}`)
      if (!res.ok) throw new Error(await parseApiError(res))
      return (await res.json()) as AdminUsersResponse
    },
  })
}

export function useAdminUserAction() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ userId, action }: { userId: string; action: AdminUserAction }) => {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      if (!res.ok) throw new Error(await parseApiError(res))
      const data = (await res.json()) as { user: AdminUserRecord }
      return data.user
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.usersAll })
    },
  })
}

export function useAdminUserSupport() {
  return useMutation({
    mutationFn: async ({ userId, action }: { userId: string; action: AdminSupportAction }) => {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/support`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      if (!res.ok) throw new Error(await parseApiError(res))
      return (await res.json()) as { ok: boolean; message: string }
    },
  })
}

// ---------------------------------------------------------------------------
// F32: Allowed emails (invite-only access control)
// ---------------------------------------------------------------------------

export function useAdminAllowedEmails() {
  return useQuery({
    queryKey: adminKeys.allowedEmails,
    queryFn: async (): Promise<AdminAllowedEmailsResponse> => {
      const res = await fetch('/api/admin/allowed-emails')
      if (!res.ok) throw new Error(await parseApiError(res))
      return (await res.json()) as AdminAllowedEmailsResponse
    },
  })
}

export function useAddAllowedEmails() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { emails: string[]; note?: string | null }) => {
      const res = await fetch('/api/admin/allowed-emails', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      })
      if (!res.ok) throw new Error(await parseApiError(res))
      return (await res.json()) as { added: number; skipped: number; emails: string[] }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.allowedEmails })
    },
  })
}

export function useToggleAllowlist() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await fetch('/api/admin/allowed-emails', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled }),
      })
      if (!res.ok) throw new Error(await parseApiError(res))
      return (await res.json()) as { enabled: boolean; updatedAt: string }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.allowedEmails })
    },
  })
}

export function useDeleteAllowedEmail() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (email: string) => {
      const res = await fetch('/api/admin/allowed-emails', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      if (!res.ok) throw new Error(await parseApiError(res))
      return (await res.json()) as { ok: boolean }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.allowedEmails })
    },
  })
}
