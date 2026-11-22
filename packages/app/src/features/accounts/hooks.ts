import {
  ACCOUNT_TYPE_LABELS,
  BASE_CURRENCY,
  convertMinorInverse,
  FIAT_CURRENCIES,
  formatMoney,
  loanNetWorthTotals,
  moveId,
  netWorth,
  summarizeLoan,
  type AccountType,
  type Holding,
  type Rates,
} from '@spendy/core'
import type { SpendyClient } from '@spendy/supabase'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import { queryKeys } from '../../lib/query-keys'
import { useRouteParam, useSearchParam } from '../../lib/navigation'
import { useSupabase } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useLoansQuery } from '../loans/hooks'
import { useProfile } from '../profile/hooks'

// Balances are cast to text so bigint minor units never pass through a JS number (T1).
// FK hints are required: account_balances also links accounts to assets, so the plain
// accounts -> assets embed is ambiguous to PostgREST.
const ACCOUNT_COLUMNS = `
  id, template_id, name, type, icon, color, sort_order, archived_at, include_in_net_worth,
  currency:assets!accounts_asset_fkey(code, scale),
  balances:account_balances(balance::text, currency:assets!account_balances_asset_fkey(code, scale))
`

async function fetchAccounts(supabase: SpendyClient) {
  const { data, error } = await supabase
    .from('accounts')
    .select(ACCOUNT_COLUMNS)
    .is('deleted_at', null)
    .order('sort_order')
    .order('created_at')
  if (error) throw error
  return data
}

type AccountRow = Awaited<ReturnType<typeof fetchAccounts>>[number]

export type Account = {
  id: string
  templateId: string | null
  name: string
  type: AccountType
  typeLabel: string
  icon: string
  color: string
  asset: string
  scale: number
  archived: boolean
  includeInNetWorth: boolean
  /** Balance in the account's own asset, minor units. */
  balance: bigint
  /** Every asset the account holds (several only for crypto exchanges, F33). */
  holdings: Holding[]
}

function toAccount(row: AccountRow): Account {
  const counted = !row.archived_at && row.include_in_net_worth
  const holdings = row.balances.map((b) => ({
    accountId: row.id,
    asset: b.currency.code,
    scale: b.currency.scale,
    balance: BigInt(b.balance),
    counted,
  }))
  const type = row.type as AccountType
  return {
    id: row.id,
    templateId: row.template_id,
    name: row.name,
    type,
    typeLabel: ACCOUNT_TYPE_LABELS[type],
    icon: row.icon,
    color: row.color,
    asset: row.currency.code,
    scale: row.currency.scale,
    archived: Boolean(row.archived_at),
    includeInNetWorth: row.include_in_net_worth,
    balance: holdings.find((h) => h.asset === row.currency.code)?.balance ?? 0n,
    holdings,
  }
}

function toAccounts(rows: AccountRow[]) {
  // Sorted here too, so optimistic reorders show before the refetch.
  return [...rows].sort((a, b) => a.sort_order - b.sort_order).map(toAccount)
}

/**
 * All of the user's accounts (active and archived) in display order. One small per-user list,
 * so it's fetched whole (no pagination) and every account screen reads from this cache.
 */
function useAccountsQuery<T>(select: (rows: AccountRow[]) => T) {
  const supabase = useSupabase()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.accounts(userId),
    enabled: Boolean(userId),
    queryFn: () => fetchAccounts(supabase),
    select,
  })
}

export function useAccounts() {
  return useAccountsQuery(toAccounts)
}

/** The account named by the `id` route segment. */
export function useRouteAccount() {
  const id = useRouteParam('id')
  return useAccountsQuery((rows) => {
    const row = rows.find((r) => r.id === id)
    return row ? toAccount(row) : null
  })
}

/** Latest cached USD/BDT rate and coin prices (refreshed server-side, system-design 8). */
export function useRates() {
  const supabase = useSupabase()

  return useQuery({
    queryKey: queryKeys.rates,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Rates & { updatedAt: string | null }> => {
      const [fx, prices, assets] = await Promise.all([
        supabase
          .from('fx_rates')
          .select('rate::text, fetched_at')
          .eq('base', 'USD')
          .eq('quote', 'BDT')
          .maybeSingle(),
        supabase.from('crypto_prices').select('symbol, price_usdt::text'),
        supabase.from('assets').select('code, binance_symbol').not('binance_symbol', 'is', null),
      ])
      if (fx.error) throw fx.error
      if (prices.error) throw prices.error
      if (assets.error) throw assets.error

      const bySymbol = new Map(prices.data.map((p) => [p.symbol, p.price_usdt]))
      const pricesUsdt: Record<string, string> = {}
      for (const asset of assets.data) {
        const price = asset.binance_symbol ? bySymbol.get(asset.binance_symbol) : undefined
        if (price) pricesUsdt[asset.code] = price
      }
      return { usdBdt: fx.data?.rate ?? null, pricesUsdt, updatedAt: fx.data?.fetched_at ?? null }
    },
  })
}

export type AccountView = Account & {
  balanceLabel: string
  /** "≈ ৳1,22,450.00" for non-BDT accounts once a rate is known. */
  baseLabel: string | null
}

function toView(account: Account, baseValue: bigint | null | undefined): AccountView {
  return {
    ...account,
    balanceLabel: formatMoney(account.balance, account.asset, account.scale),
    baseLabel:
      account.asset !== BASE_CURRENCY && baseValue != null
        ? `≈ ${formatMoney(baseValue, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale)}`
        : null,
  }
}

export type MoneyTabView = 'accounts' | 'loans'

export const MONEY_TAB_VIEWS: { value: MoneyTabView; label: string }[] = [
  { value: 'accounts', label: 'Accounts' },
  { value: 'loans', label: 'Loans' },
]

/** Money tab view state; `/money?view=loans` opens directly on Loans. */
export function useMoneyTab() {
  const param = useSearchParam('view')
  const [view, setView] = useState<MoneyTabView>(param === 'loans' ? 'loans' : 'accounts')
  return { view, setView }
}

/** Accounts + open loans valued in BDT plus the net worth total (F6, F28), formatted for display. */
export function useNetWorth() {
  const accounts = useAccounts()
  const loans = useLoansQuery()
  const rates = useRates()
  const displayCurrency = useProfile().data?.display_currency ?? BASE_CURRENCY

  const data = useMemo(() => {
    if (!accounts.data || !rates.data) return null
    const loanItems = (loans.data ?? []).map((loan) => {
      const summary = summarizeLoan(
        loan.principal,
        loan.repayments.map((r) => r.amount),
      )
      return { direction: loan.direction, asset: loan.asset, remaining: summary.remaining }
    })
    const loanTotals = loanNetWorthTotals(loanItems, rates.data)
    const result = netWorth({
      holdings: accounts.data.flatMap((a) => a.holdings),
      rates: rates.data,
      receivables: loanTotals.receivablesBase,
      payables: loanTotals.payablesBase,
    })
    const { usdBdt } = rates.data
    const formatDisplay = (base: bigint) =>
      displayCurrency === 'USD' && usdBdt
        ? formatMoney(
            convertMinorInverse(
              base,
              FIAT_CURRENCIES.BDT.scale,
              usdBdt,
              FIAT_CURRENCIES.USD.scale,
            ),
            'USD',
            FIAT_CURRENCIES.USD.scale,
          )
        : formatMoney(base, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale)

    const accountsBase = result.total - loanTotals.receivablesBase + loanTotals.payablesBase
    const missingRates = [...new Set([...result.missingRates, ...loanTotals.missingRates])]
    const views = accounts.data.map((a) => toView(a, result.byAccount.get(a.id)))
    return {
      totalLabel: formatDisplay(result.total),
      accountsTotalLabel: formatDisplay(accountsBase),
      receivablesLabel: formatDisplay(loanTotals.receivablesBase),
      payablesLabel: formatDisplay(loanTotals.payablesBase),
      hasLoanBalance: loanTotals.receivablesBase > 0n || loanTotals.payablesBase > 0n,
      missingRates,
      ratesUpdatedAt: rates.data.updatedAt,
      active: views.filter((a) => !a.archived),
      archived: views.filter((a) => a.archived),
    }
  }, [accounts.data, loans.data, rates.data, displayCurrency])

  return {
    data,
    isPending: accounts.isPending || rates.isPending,
    isError: accounts.isError || rates.isError,
    refetch: () => Promise.all([accounts.refetch(), loans.refetch(), rates.refetch()]),
  }
}

/** One account with its labels, for the detail and reconcile screens. */
export function useRouteAccountView() {
  const account = useRouteAccount()
  const netWorthData = useNetWorth().data
  const view = useMemo(() => {
    if (!account.data) return account.data
    const all = [...(netWorthData?.active ?? []), ...(netWorthData?.archived ?? [])]
    return all.find((a) => a.id === account.data?.id) ?? toView(account.data, null)
  }, [account.data, netWorthData])

  return { data: view, isPending: account.isPending, isError: account.isError }
}

/** Invalidates the accounts list after a write. */
function useInvalidateAccounts() {
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.accounts(userId) })
}

/** Archive or restore an account (F5). History stays; archived accounts leave net worth. */
export function useArchiveAccount(account: Account | null | undefined) {
  const supabase = useSupabase()
  const invalidate = useInvalidateAccounts()
  const [confirming, setConfirming] = useState(false)

  const mutation = useMutation({
    mutationFn: async (archive: boolean) => {
      if (!account) return
      const now = new Date().toISOString()
      const { error } = await supabase
        .from('accounts')
        .update({ archived_at: archive ? now : null, updated_at: now })
        .eq('id', account.id)
      if (error) throw error
    },
    onSuccess: async () => {
      setConfirming(false)
      await invalidate()
    },
  })

  return {
    confirming,
    /** Archiving asks first; unarchiving doesn't. */
    request: () => (account?.archived ? mutation.mutate(false) : setConfirming(true)),
    confirm: () => mutation.mutate(true),
    cancel: () => {
      setConfirming(false)
      mutation.reset()
    },
    /** Archiving with money still in the account hides that money from net worth. */
    hasBalance: Boolean(account?.holdings.some((h) => h.balance !== 0n)),
    isPending: mutation.isPending,
    error: mutation.error ? errorMessage(mutation.error) : null,
  }
}

/** Reorder mode for the active accounts list (F4): move up/down, saved right away. */
export function useReorderAccounts(active: Account[]) {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const key = queryKeys.accounts(userId)
  const [isReordering, setReordering] = useState(false)

  const mutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.rpc('reorder_accounts', { p_ids: ids })
      if (error) throw error
    },
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<AccountRow[]>(key)
      const order = new Map(ids.map((id, i) => [id, (i + 1) * 10]))
      queryClient.setQueryData<AccountRow[]>(key, (rows) =>
        rows?.map((r) => ({ ...r, sort_order: order.get(r.id) ?? r.sort_order })),
      )
      return { previous }
    },
    onError: (_error, _ids, context) => queryClient.setQueryData(key, context?.previous),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  })

  function move(id: string, offset: -1 | 1) {
    const ids = moveId(
      active.map((a) => a.id),
      id,
      offset,
    )
    if (ids) mutation.mutate(ids)
  }

  return {
    isReordering,
    start: () => setReordering(true),
    done: () => setReordering(false),
    moveUp: (id: string) => move(id, -1),
    moveDown: (id: string) => move(id, 1),
    error: mutation.error ? errorMessage(mutation.error) : null,
  }
}

export { useInvalidateAccounts }
