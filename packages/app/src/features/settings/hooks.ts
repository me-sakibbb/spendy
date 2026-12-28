import {
  BASE_CURRENCY,
  buildTransactionsCsv,
  displayNameSchema,
  exportDateRange,
  exportFilename,
  FIAT_CURRENCIES,
  formatMoney,
  parseAmount,
  toTypedAmount,
  type CsvTransactionRow,
  type ExportRange,
  type FiatCurrency,
  type ThemePreference,
  type TransactionKind,
} from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import type { LedgerTransaction, TransactionCursor, TransactionFilter } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { queryKeys } from '../../lib/query-keys'
import { ROUTES } from '../../lib/routes'
import {
  useAnalytics,
  useHaptics,
  useLedger,
  useServices,
  useSupabase,
} from '../../provider/services'
import { useAccounts, useSetAccountLowBalanceThreshold } from '../accounts/hooks'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useProfile, useUpdateProfile } from '../profile/hooks'
import { useToast } from '../toast/toast'

const EXPORT_PAGE_SIZE = 200
const MAX_EXPORT_PAGES = 500
const REPORT_ONLY_KINDS: TransactionKind[] = ['expense', 'fee', 'income']

/** Wipes all financial data for the signed-in user and re-seeds default categories (F30). */
export function useResetUserData() {
  const ledger = useLedger()
  const queryClient = useQueryClient()
  const router = useAppRouter()
  const haptics = useHaptics()
  const toast = useToast()

  const mutation = useMutation({
    mutationFn: () => ledger.resetUserData(),
    onSuccess: async () => {
      await queryClient.invalidateQueries()
      haptics.success()
      toast.show({ message: 'All data reset. Fresh start!' })
      router.replace(ROUTES.home)
    },
    onError: (err) => {
      toast.show({ message: errorMessage(err) })
    },
  })

  return {
    reset: () => mutation.mutateAsync(),
    isPending: mutation.isPending,
  }
}

/** Edits the signed-in user's display name from the Settings sheet (F30). */
export function useEditDisplayName() {
  const current = useProfile().data?.display_name ?? ''
  const updateProfile = useUpdateProfile()
  const haptics = useHaptics()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  function openSheet() {
    setDraft(current)
    setValidationError(null)
    setOpen(true)
  }

  function closeSheet() {
    if (!updateProfile.isPending) setOpen(false)
  }

  async function save() {
    const parsed = displayNameSchema.safeParse(draft)
    if (!parsed.success) {
      setValidationError(parsed.error.issues[0]?.message ?? 'Enter your name')
      return
    }
    setValidationError(null)
    await updateProfile.mutateAsync({ display_name: parsed.data })
    haptics.success()
    toast.show({ message: 'Name updated' })
    setOpen(false)
  }

  return {
    open,
    draft,
    setDraft: (value: string) => {
      setDraft(value)
      if (validationError) setValidationError(null)
    },
    error: validationError,
    isPending: updateProfile.isPending,
    openSheet,
    closeSheet,
    save,
  }
}

/** Edits per-account low-balance alert thresholds in BDT (0 disables an account's alert). */
export function useEditLowBalanceAlerts() {
  const accountsQuery = useAccounts()
  const setThreshold = useSetAccountLowBalanceThreshold()
  const haptics = useHaptics()
  const toast = useToast()
  const analytics = useAnalytics()

  const [open, setOpen] = useState(false)
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  const accounts = (accountsQuery.data ?? [])
    .filter((a) => !a.archived)
    .sort((a, b) => {
      const aEnabled = a.lowBalanceThresholdBase > 0n ? 0 : 1
      const bEnabled = b.lowBalanceThresholdBase > 0n ? 0 : 1
      return aEnabled - bEnabled
    })

  const enabledAccounts = accounts.filter((a) => a.lowBalanceThresholdBase > 0n)
  const subtitle =
    enabledAccounts.length === 0
      ? 'Off'
      : enabledAccounts.length <= 3
        ? enabledAccounts.map((a) => a.name).join(', ')
        : `${enabledAccounts.length} accounts`

  const selectedAccount = selectedAccountId
    ? (accounts.find((a) => a.id === selectedAccountId) ?? null)
    : null

  function openSheet() {
    setSelectedAccountId(null)
    setValidationError(null)
    setOpen(true)
  }

  function closeSheet() {
    if (!setThreshold.isPending) {
      setOpen(false)
      setSelectedAccountId(null)
    }
  }

  function selectAccount(accountId: string) {
    const target = accounts.find((a) => a.id === accountId)
    if (!target) return
    setSelectedAccountId(accountId)
    setDraft(
      target.lowBalanceThresholdBase > 0n
        ? toTypedAmount(target.lowBalanceThresholdBase, FIAT_CURRENCIES.BDT.scale)
        : '0',
    )
    setValidationError(null)
  }

  function backToList() {
    if (!setThreshold.isPending) {
      setSelectedAccountId(null)
      setValidationError(null)
    }
  }

  async function save(overrideAmount?: string) {
    if (!selectedAccount) return
    const input = (overrideAmount ?? draft).trim()
    const parsed = input === '' ? 0n : parseAmount(input, FIAT_CURRENCIES.BDT.scale)
    if (parsed === null || parsed < 0n) {
      setValidationError('Enter a valid BDT amount (or 0 to turn off)')
      return
    }
    setValidationError(null)
    await setThreshold.mutateAsync({ accountId: selectedAccount.id, thresholdBase: parsed })
    analytics.capture('low_balance_threshold_updated', { enabled: parsed > 0n })
    haptics.success()
    toast.show({
      message:
        parsed > 0n
          ? `${selectedAccount.name} alert set to ${formatMoney(parsed, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale)}`
          : `${selectedAccount.name} alert turned off`,
    })
    setSelectedAccountId(null)
  }

  return {
    open,
    accounts,
    selectedAccount,
    draft,
    subtitle,
    setDraft: (value: string) => {
      setDraft(value)
      if (validationError) setValidationError(null)
    },
    error: validationError,
    isPending: setThreshold.isPending,
    openSheet,
    closeSheet,
    selectAccount,
    backToList,
    save,
  }
}

/** Preference pickers and toggles for Settings (F30): theme, display currency, cloud AI. */
export function usePreferenceSettings() {
  const profile = useProfile().data
  const updateProfile = useUpdateProfile()
  const haptics = useHaptics()

  const theme = (profile?.theme as ThemePreference | undefined) ?? 'system'
  const displayCurrency = (profile?.display_currency as FiatCurrency | undefined) ?? 'BDT'
  const cloudAiEnabled = profile?.cloud_ai_enabled ?? true

  function setTheme(next: ThemePreference) {
    if (next === theme) return
    haptics.tap()
    updateProfile.mutate({ theme: next })
  }

  function setDisplayCurrency(next: FiatCurrency) {
    if (next === displayCurrency) return
    haptics.tap()
    updateProfile.mutate({ display_currency: next })
  }

  function setCloudAiEnabled(next: boolean) {
    if (next === cloudAiEnabled) return
    haptics.tap()
    updateProfile.mutate({ cloud_ai_enabled: next })
  }

  return {
    theme,
    displayCurrency,
    cloudAiEnabled,
    setTheme,
    setDisplayCurrency,
    setCloudAiEnabled,
    isPending: updateProfile.isPending,
  }
}

export type ExportCsvOptions = {
  range: ExportRange
  includeOtherKinds: boolean
}

/**
 * Exports transactions to an RFC 4180 CSV via paged `Ledger.listTransactions` fetches (F30).
 * Delivers through platform `exportFile` (direct download on web, native share sheet on Android).
 */
export function useExportTransactionsCsv() {
  const ledger = useLedger()
  const { exportFile } = useServices()
  const accountsQuery = useAccounts()
  const haptics = useHaptics()
  const toast = useToast()
  const analytics = useAnalytics()

  const mutation = useMutation({
    mutationFn: async ({ range, includeOtherKinds }: ExportCsvOptions) => {
      if (!exportFile) {
        throw new Error('CSV export is not available on this device')
      }

      const now = new Date()
      const { start, end } = exportDateRange(range, now)
      const filter: TransactionFilter = {
        start,
        end,
        kinds: includeOtherKinds ? undefined : REPORT_ONLY_KINDS,
      }

      const [categories, accountsResult] = await Promise.all([
        ledger.listCategories(),
        accountsQuery.data
          ? Promise.resolve(accountsQuery.data)
          : accountsQuery.refetch().then((r) => r.data ?? []),
      ])

      const accountById = new Map(accountsResult.map((a) => [a.id, a]))
      const categoryById = new Map(categories.map((c) => [c.id, c]))

      const resolveCategoryPath = (categoryId: string | null): string | null => {
        if (!categoryId) return null
        const cat = categoryById.get(categoryId)
        if (!cat) return null
        if (!cat.parentId) return cat.name
        const parent = categoryById.get(cat.parentId)
        return parent ? `${parent.name} > ${cat.name}` : cat.name
      }

      const rows: LedgerTransaction[] = []
      let cursor: TransactionCursor | null = null
      for (let page = 0; page < MAX_EXPORT_PAGES; page++) {
        const result = await ledger.listTransactions(filter, cursor, EXPORT_PAGE_SIZE)
        rows.push(...result.items)
        cursor = result.next
        if (!cursor) break
      }

      if (rows.length === 0) {
        return { count: 0 }
      }

      const csvRows: CsvTransactionRow[] = rows.map((tx) => {
        const account = accountById.get(tx.accountId)
        const peerAccount = tx.peer ? accountById.get(tx.peer.accountId) : undefined
        const scale =
          account?.holdings.find((h) => h.asset === tx.asset)?.scale ?? account?.scale ?? 2
        return {
          occurredAt: tx.occurredAt,
          kind: tx.kind,
          accountName: account?.name ?? tx.accountId,
          amount: tx.amount,
          currency: tx.asset,
          scale,
          baseAmount: tx.baseAmount,
          rateToBase: tx.rateToBase,
          categoryPath: resolveCategoryPath(tx.categoryId),
          peerAccountName: peerAccount?.name ?? (tx.peer ? tx.peer.accountId : null),
          note: tx.note,
          tags: tx.tags.map((t) => t.name),
          source: tx.source,
        }
      })

      const csv = buildTransactionsCsv(csvRows)
      const filename = exportFilename(range, now)
      await exportFile(filename, csv, 'text/csv;charset=utf-8')
      analytics.capture('csv_exported', { range, include_other_kinds: includeOtherKinds })
      return { count: rows.length }
    },
    onSuccess: ({ count }) => {
      if (count === 0) {
        toast.show({ message: 'No transactions in that period' })
        return
      }
      haptics.success()
      toast.show({
        message: `Exported ${count} ${count === 1 ? 'transaction' : 'transactions'}`,
      })
    },
    onError: (err) => {
      toast.show({ message: errorMessage(err) })
    },
  })

  return {
    exportCsv: (options: ExportCsvOptions) => mutation.mutateAsync(options),
    isPending: mutation.isPending,
  }
}

/** Manages the user's personal Google (Gemini) API key stored in `user_ai_settings`. */
export function useGeminiApiKey() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const haptics = useHaptics()
  const toast = useToast()

  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  const query = useQuery({
    queryKey: queryKeys.aiSettings(userId),
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('user_ai_settings')
        .select('gemini_api_key')
        .eq('user_id', userId!)
        .maybeSingle()
      if (error) throw error
      return data?.gemini_api_key?.trim() || null
    },
  })

  const saveMutation = useMutation({
    mutationFn: async (nextKey: string | null) => {
      if (!userId) throw new Error('Not signed in')
      const nowIso = new Date().toISOString()
      const { error } = await supabase.from('user_ai_settings').upsert(
        {
          user_id: userId,
          gemini_api_key: nextKey,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' },
      )
      if (error) throw error
      return nextKey
    },
    onSuccess: (nextKey) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.aiSettings(userId) })
      haptics.success()
      toast.show({
        message: nextKey ? 'Google API key saved' : 'Google API key removed',
      })
      setOpen(false)
    },
    onError: (err) => {
      toast.show({ message: errorMessage(err) })
    },
  })

  const savedKey = query.data ?? null
  const maskedKey = savedKey ? `••••••${savedKey.slice(-4)}` : null

  function openSheet() {
    setDraft('')
    setValidationError(null)
    setOpen(true)
  }

  function closeSheet() {
    if (!saveMutation.isPending) setOpen(false)
  }

  async function save() {
    const trimmed = draft.trim()
    if (trimmed.length < 10 || trimmed.length > 256) {
      setValidationError('Paste a valid Google AI Studio (Gemini) API key')
      return
    }
    setValidationError(null)
    await saveMutation.mutateAsync(trimmed)
  }

  async function clear() {
    setValidationError(null)
    await saveMutation.mutateAsync(null)
  }

  return {
    hasKey: Boolean(savedKey),
    maskedKey,
    open,
    draft,
    setDraft: (value: string) => {
      setDraft(value)
      if (validationError) setValidationError(null)
    },
    error: validationError,
    isPending: saveMutation.isPending,
    openSheet,
    closeSheet,
    save,
    clear,
  }
}
