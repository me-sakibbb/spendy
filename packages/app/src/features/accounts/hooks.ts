import {
  ACCOUNT_GROUP_META,
  ACCOUNT_TYPE_LABELS,
  BASE_CURRENCY,
  convertMinorInverse,
  defaultAccountIsLiquid,
  FIAT_CURRENCIES,
  formatMoney,
  isPortfolioAccount,
  loanNetWorthTotals,
  MIN_CATEGORIZE_NOTE_LENGTH,
  moveId,
  netWorth,
  normalizeCategorizeNote,
  receivableNetWorthTotals,
  summarizeCryptoPortfolio,
  summarizeLoan,
  summarizeReceivable,
  type AccountType,
  type AssetInfo,
  type AssetKind,
  type ClassifyAccountResponse,
  type CryptoHolding,
  type Holding,
  type Rates,
  type StockPriceQuote,
} from '@spendy/core'
import type { SpendyClient } from '@spendy/supabase'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'

import { queryKeys } from '../../lib/query-keys'
import { useAppRouter, useRouteParam, useSearchParam } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useHaptics, useServices, useSupabase } from '../../provider/services'
import { errorMessage } from '../auth/errors'
import { useSession } from '../auth/session'
import { useLoansQuery } from '../loans/hooks'
import { useProfile } from '../profile/hooks'
import { useReceivablesQuery } from '../receivables/hooks'
import { useDebounced } from '../tags/hooks'
import { useToast } from '../toast/toast'

// Balances are cast to text so bigint minor units never pass through a JS number (T1).
// FK hints are required: account_balances also links accounts to assets, so the plain
// accounts -> assets embed is ambiguous to PostgREST.
const ACCOUNT_COLUMNS = `
  id, template_id, name, type, icon, color, sort_order, archived_at, include_in_net_worth, show_on_home, is_liquid,
  low_balance_threshold_base::text,
  currency:assets!accounts_asset_fkey(code, scale),
  balances:account_balances(
    balance::text,
    cost_base::text,
    currency:assets!account_balances_asset_fkey(code, scale, kind, name)
  )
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

export type AccountHolding = Holding & {
  costBase: bigint
  name: string
  kind: AssetKind
}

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
  showOnHome: boolean
  isLiquid: boolean
  /** Low-balance alert threshold in BDT poisha (0n disables). */
  lowBalanceThresholdBase: bigint
  /** Balance in the account's own asset, minor units. */
  balance: bigint
  /** Every asset the account holds (several for crypto exchanges, F33). */
  holdings: AccountHolding[]
}

function toAccount(row: AccountRow): Account {
  const counted = !row.archived_at && row.include_in_net_worth
  const holdings: AccountHolding[] = row.balances.map((b) => ({
    accountId: row.id,
    asset: b.currency.code,
    scale: b.currency.scale,
    balance: BigInt(b.balance),
    costBase: BigInt(b.cost_base),
    name: b.currency.name,
    kind: b.currency.kind as AssetKind,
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
    showOnHome: row.show_on_home,
    isLiquid: row.is_liquid,
    lowBalanceThresholdBase: BigInt(row.low_balance_threshold_base ?? '0'),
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

/** Resolves the effective asset & scale for an account (requiring a sub-asset on portfolio accounts). */
export function resolveAccountSelection(
  account: Account | undefined,
  selectedAsset?: string | null,
): {
  asset: string
  scale: number
  holding: AccountHolding | undefined
  isValid: boolean
} {
  if (!account) {
    return { asset: 'BDT', scale: 2, holding: undefined, isValid: false }
  }
  if (!isPortfolioAccount(account.type)) {
    const holding = account.holdings.find((h) => h.asset === account.asset)
    return { asset: account.asset, scale: account.scale, holding, isValid: true }
  }
  const cleanAsset = selectedAsset?.trim() || ''
  if (!cleanAsset) {
    return { asset: account.asset, scale: account.scale, holding: undefined, isValid: false }
  }
  const holding = account.holdings.find((h) => h.asset === cleanAsset)
  return {
    asset: cleanAsset,
    scale: holding?.scale ?? account.scale,
    holding,
    isValid: true,
  }
}

/** Picks an active non-portfolio account id (preferring `preferredId` if eligible). */
export function defaultNonPortfolioAccountId(
  accounts: readonly Account[],
  preferredId?: string | null,
): string {
  const active = accounts.filter((a) => !a.archived && !isPortfolioAccount(a.type))
  if (preferredId) {
    const match = active.find((a) => a.id === preferredId)
    if (match) return match.id
  }
  return active[0]?.id ?? ''
}

/** The account named by the `id` route segment. */
export function useRouteAccount() {
  const id = useRouteParam('id')
  return useAccountsQuery((rows) => {
    const row = rows.find((r) => r.id === id)
    return row ? toAccount(row) : null
  })
}

/** All registered fiat, crypto & stock assets from the reference catalog (F33). */
export function useAssets() {
  const supabase = useSupabase()
  return useQuery({
    queryKey: queryKeys.assets,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('assets')
        .select('code, kind, scale, name, binance_symbol, market_symbol, quote_currency')
        .order('code')
      if (error) throw error
      const list: AssetInfo[] = data.map((row) => ({
        code: row.code,
        kind: row.kind as AssetKind,
        scale: row.scale,
        name: row.name,
        binanceSymbol: row.binance_symbol,
        marketSymbol: row.market_symbol,
        quoteCurrency: (row.quote_currency as AssetInfo['quoteCurrency']) ?? null,
      }))
      const byCode = new Map(list.map((a) => [a.code, a]))
      const crypto = list.filter((a) => a.kind === 'crypto')
      const stocks = list.filter((a) => a.kind === 'stock')
      return { list, byCode, crypto, stocks }
    },
  })
}

const FX_STALE_MS = 60 * 60_000
const PRICES_STALE_MS = 5 * 60_000

async function readRatesFromDb(supabase: SpendyClient) {
  const [fx, prices, stockRows, assets] = await Promise.all([
    supabase
      .from('fx_rates')
      .select('base, rate::text, fetched_at')
      .in('base', ['USD', 'USDT'])
      .eq('quote', 'BDT'),
    supabase.from('crypto_prices').select('symbol, price_usdt::text, fetched_at'),
    supabase.from('stock_prices').select('symbol, price::text, currency, fetched_at'),
    supabase.from('assets').select('code, kind, binance_symbol, market_symbol'),
  ])
  if (fx.error) throw fx.error
  if (prices.error) throw prices.error
  if (stockRows.error) throw stockRows.error
  if (assets.error) throw assets.error

  const usdRow = fx.data.find((r) => r.base === 'USD')
  const usdtRow = fx.data.find((r) => r.base === 'USDT')

  const bySymbol = new Map(prices.data.map((p) => [p.symbol, p]))
  const byStockSymbol = new Map(stockRows.data.map((p) => [p.symbol, p]))
  const pricesUsdt: Record<string, string> = {}
  const stockPrices: Record<string, StockPriceQuote> = {}
  let pricesUpdatedAt: string | null = usdtRow?.fetched_at ?? null
  let missingAnyPrice = false
  for (const asset of assets.data) {
    if (asset.binance_symbol) {
      const entry = bySymbol.get(asset.binance_symbol)
      if (entry) {
        pricesUsdt[asset.code] = entry.price_usdt
        if (!pricesUpdatedAt || entry.fetched_at > pricesUpdatedAt) {
          pricesUpdatedAt = entry.fetched_at
        }
      } else {
        missingAnyPrice = true
      }
    }
    if (asset.kind === 'stock' && asset.market_symbol) {
      const entry = byStockSymbol.get(asset.market_symbol)
      if (entry) {
        stockPrices[asset.code] = {
          price: entry.price,
          currency: entry.currency === 'BDT' ? 'BDT' : 'USD',
        }
        if (!pricesUpdatedAt || entry.fetched_at > pricesUpdatedAt) {
          pricesUpdatedAt = entry.fetched_at
        }
      } else {
        missingAnyPrice = true
      }
    }
  }
  return {
    usdBdt: usdRow?.rate ?? null,
    usdtBdt: usdtRow?.rate ?? null,
    pricesUsdt,
    stockPrices,
    updatedAt: usdRow?.fetched_at ?? null,
    usdtUpdatedAt: usdtRow?.fetched_at ?? null,
    pricesUpdatedAt,
    missingAnyPrice,
  }
}

/**
 * Latest cached USD/BDT rate, Binance USDT/BDT rate, coin prices and stock prices.
 * If cached rates are missing or stale, triggers a throttled server refresh automatically.
 */
export function useRates() {
  const supabase = useSupabase()
  const { apiUrl = '' } = useServices()
  const accessToken = useSession().session?.access_token

  return useQuery({
    queryKey: queryKeys.rates,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<
      Rates & { updatedAt: string | null; pricesUpdatedAt: string | null }
    > => {
      const current = await readRatesFromDb(supabase)
      const now = Date.now()
      const fxStale =
        !current.usdBdt || !current.updatedAt || now - Date.parse(current.updatedAt) >= FX_STALE_MS
      const usdtStale =
        !current.usdtBdt ||
        !current.usdtUpdatedAt ||
        now - Date.parse(current.usdtUpdatedAt) >= PRICES_STALE_MS
      const pricesStale =
        usdtStale ||
        current.missingAnyPrice ||
        !current.pricesUpdatedAt ||
        now - Date.parse(current.pricesUpdatedAt) >= PRICES_STALE_MS

      if ((fxStale || pricesStale) && accessToken) {
        try {
          const res = await fetch(`${apiUrl}/api/rates/refresh`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${accessToken}` },
          })
          if (res.ok) {
            const body = (await res.json().catch(() => null)) as { refreshed?: boolean } | null
            if (body?.refreshed) {
              const fresh = await readRatesFromDb(supabase)
              return {
                usdBdt: fresh.usdBdt,
                usdtBdt: fresh.usdtBdt,
                pricesUsdt: fresh.pricesUsdt,
                stockPrices: fresh.stockPrices,
                updatedAt: fresh.updatedAt,
                pricesUpdatedAt: fresh.pricesUpdatedAt,
              }
            }
          }
        } catch {
          // Best-effort; fall back to whatever is already cached in Supabase.
        }
      }

      return {
        usdBdt: current.usdBdt,
        usdtBdt: current.usdtBdt,
        pricesUsdt: current.pricesUsdt,
        stockPrices: current.stockPrices,
        updatedAt: current.updatedAt,
        pricesUpdatedAt: current.pricesUpdatedAt,
      }
    },
  })
}

export type AccountView = Account & {
  balanceLabel: string
  /** "≈ ৳1,22,450.00" for non-BDT accounts once a rate is known. */
  baseLabel: string | null
  /** For crypto exchange accounts: number of held coins with non-zero balance (F33). */
  coinCount: number
  /** For crypto exchange accounts: unrealized P&L summary pill text (F34). */
  pnlLabel: string | null
  pnlTone: 'income' | 'expense' | 'neutral'
}

function formatDisplayMoney(base: bigint, displayCurrency: string, usdBdt: string | null): string {
  return displayCurrency === 'USD' && usdBdt
    ? formatMoney(
        convertMinorInverse(base, FIAT_CURRENCIES.BDT.scale, usdBdt, FIAT_CURRENCIES.USD.scale),
        'USD',
        FIAT_CURRENCIES.USD.scale,
      )
    : formatMoney(base, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale)
}

function formatSignedDisplay(base: bigint, displayCurrency: string, usdBdt: string | null): string {
  const abs = base < 0n ? -base : base
  const formatted = formatDisplayMoney(abs, displayCurrency, usdBdt)
  return base > 0n ? `+${formatted}` : base < 0n ? `-${formatted}` : formatted
}

function toView(
  account: Account,
  baseValue: bigint | null | undefined,
  rates: Rates | undefined,
  displayCurrency: string,
): AccountView {
  if ((account.type === 'crypto_exchange' || account.type === 'stock_broker') && rates) {
    const isStock = account.type === 'stock_broker'
    const trackedHoldings = isStock
      ? account.holdings.filter((h) => h.kind === 'stock')
      : account.holdings
    const nonZero = trackedHoldings.filter((h) => h.balance !== 0n)
    const portfolioHoldings: CryptoHolding[] = trackedHoldings.map((h) => ({
      accountId: h.accountId,
      asset: h.asset,
      name: h.name,
      scale: h.scale,
      balance: h.balance,
      costBase: h.costBase,
    }))
    const summary = summarizeCryptoPortfolio(portfolioHoldings, rates)
    const hasHoldings = nonZero.length > 0
    const hasAnyBalance = account.holdings.some((h) => h.balance !== 0n)
    const pnlTone: AccountView['pnlTone'] =
      summary.unrealizedPnlBase > 0n
        ? 'income'
        : summary.unrealizedPnlBase < 0n
          ? 'expense'
          : 'neutral'
    const pnlLabel =
      hasHoldings && summary.valuedCostBase > 0n
        ? `${formatSignedDisplay(summary.unrealizedPnlBase, displayCurrency, rates.usdBdt)}${summary.unrealizedPnlPct ? ` (${summary.unrealizedPnlPct})` : ''}`
        : null
    const unitSingular = isStock ? 'stock' : 'coin'
    const unitPlural = isStock ? 'stocks' : 'coins'

    return {
      ...account,
      balanceLabel:
        hasAnyBalance && baseValue !== null && baseValue !== undefined
          ? formatDisplayMoney(baseValue, displayCurrency, rates.usdBdt)
          : formatMoney(account.balance, account.asset, account.scale),
      baseLabel:
        hasHoldings && nonZero.length > 0
          ? `${nonZero.length} ${nonZero.length === 1 ? unitSingular : unitPlural}`
          : null,
      coinCount: nonZero.length,
      pnlLabel,
      pnlTone,
    }
  }

  return {
    ...account,
    balanceLabel: formatMoney(account.balance, account.asset, account.scale),
    baseLabel:
      account.asset !== BASE_CURRENCY && baseValue != null
        ? `≈ ${formatMoney(baseValue, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale)}`
        : null,
    coinCount: account.holdings.filter((h) => h.balance !== 0n).length,
    pnlLabel: null,
    pnlTone: 'neutral',
  }
}

export type MoneyTabView = 'accounts' | 'receivables' | 'loans'

export const MONEY_TAB_VIEWS: { value: MoneyTabView; label: string }[] = [
  { value: 'accounts', label: 'Accounts' },
  { value: 'receivables', label: 'Receivables' },
  { value: 'loans', label: 'Loans' },
]

/** Money tab view state; `/money?view=loans` or `/money?view=receivables`. */
export function useMoneyTab() {
  const param = useSearchParam('view')
  const [view, setView] = useState<MoneyTabView>(
    param === 'loans' ? 'loans' : param === 'receivables' ? 'receivables' : 'accounts',
  )
  return { view, setView }
}

/** Accounts + open loans + disbursement balances valued in BDT plus net worth (F6, F28, F54). */
export function useNetWorth() {
  const accounts = useAccounts()
  const loans = useLoansQuery()
  const receivables = useReceivablesQuery()
  const rates = useRates()
  const displayCurrency = useProfile().data?.display_currency ?? BASE_CURRENCY

  const data = useMemo(() => {
    if (!accounts.data || !rates.data) return null
    const loanItems = (loans.data ?? []).map((loan) => {
      const summary = summarizeLoan(
        loan.principal,
        loan.repayments.map((r) => r.loanAmount),
        loan.writeOffs.map((w) => w.loanAmount),
      )
      return {
        direction: loan.direction,
        asset: loan.asset,
        remaining: summary.remaining,
        rateToBase: loan.rateToBase,
      }
    })
    const loanTotals = loanNetWorthTotals(loanItems, rates.data)
    const recItems = (receivables.data ?? []).map((rec) => {
      const s = summarizeReceivable({
        expectedAmount: rec.expectedAmount,
        settledAt: rec.settledAt,
        plannedDisbursements: rec.items.map((i) => i.plannedAmount),
        receiptIncomes: rec.receipts.map((r) => r.incomeAmount),
        receiptHolds: rec.receipts.map((r) => r.holdAmount),
        disbursementsOut: rec.disbursements.map((d) => d.amount),
      })
      return {
        asset: rec.asset,
        netDisbursementBalance: s.netDisbursementBalance,
        preDisbursedAdvance: s.preDisbursedAdvance,
      }
    })
    const recTotals = receivableNetWorthTotals(recItems, rates.data)

    const totalReceivablesBase = loanTotals.receivablesBase + recTotals.preDisbursedAdvanceBase
    const totalPayablesBase = loanTotals.payablesBase + recTotals.unpaidDisbursementPayableBase

    const result = netWorth({
      holdings: accounts.data.flatMap((a) => a.holdings),
      rates: rates.data,
      receivables: totalReceivablesBase,
      payables: totalPayablesBase,
    })
    const { usdBdt } = rates.data
    const formatDisplay = (base: bigint) => formatDisplayMoney(base, displayCurrency, usdBdt)

    const activeRaw = accounts.data.filter((a) => !a.archived)
    const stockAccounts = activeRaw.filter((a) => a.type === 'stock_broker')
    const stockHoldings: CryptoHolding[] = stockAccounts
      .filter((a) => a.includeInNetWorth)
      .flatMap((a) =>
        a.holdings
          .filter((h) => h.kind === 'stock')
          .map((h) => ({
            accountId: h.accountId,
            asset: h.asset,
            name: h.name,
            scale: h.scale,
            balance: h.balance,
            costBase: h.costBase,
          })),
      )
    const stockSummary = summarizeCryptoPortfolio(stockHoldings, rates.data)
    const hasStockHoldings = stockHoldings.some((h) => h.balance !== 0n)

    const accountsBase = result.total - totalReceivablesBase + totalPayablesBase
    let liquidBase = 0n
    let nonLiquidBase = 0n
    for (const acc of accounts.data) {
      if (acc.archived || !acc.includeInNetWorth) continue
      const val = result.byAccount.get(acc.id) ?? 0n
      if (acc.isLiquid) liquidBase += val
      else nonLiquidBase += val
    }
    const missingRates = [
      ...new Set([...result.missingRates, ...loanTotals.missingRates, ...recTotals.missingRates]),
    ]
    const views = accounts.data.map((a) =>
      toView(a, result.byAccount.get(a.id), rates.data, displayCurrency),
    )

    const activeViews = views.filter((a) => !a.archived)

    const byType = new Map<AccountType, AccountView[]>()
    const typeOrder: AccountType[] = []
    for (const v of activeViews) {
      let bucket = byType.get(v.type)
      if (!bucket) {
        bucket = []
        byType.set(v.type, bucket)
        typeOrder.push(v.type)
      }
      bucket.push(v)
    }

    // Non-portfolio types always group under their parent category (even with 1 account).
    // Single portfolio accounts (e.g. 1 Binance) stay direct since they already hold coins/stocks.
    // Custom ("Other accounts") always sorts last.
    const sortedTypes = [...typeOrder].sort(
      (a, b) => (a === 'custom' ? 1 : 0) - (b === 'custom' ? 1 : 0),
    )
    const groupedActive: MoneyAccountEntry[] = sortedTypes.map((type) => {
      const groupAccounts = byType.get(type)!
      if (isPortfolioAccount(type) && groupAccounts.length === 1) {
        return { kind: 'single', account: groupAccounts[0]! }
      }
      const meta = ACCOUNT_GROUP_META[type]
      let sumBase = 0n
      let allValued = true
      for (const acc of groupAccounts) {
        const val = result.byAccount.get(acc.id)
        if (val === null || val === undefined) {
          allValued = false
        } else {
          sumBase += val
        }
      }
      return {
        kind: 'group',
        group: {
          type,
          title: meta.label,
          icon: meta.icon,
          color: meta.color,
          balanceLabel: allValued ? formatDisplay(sumBase) : '—',
          accounts: groupAccounts,
        },
      }
    })

    return {
      totalBase: result.total,
      accountsBase,
      receivablesBase: totalReceivablesBase,
      payablesBase: totalPayablesBase,
      totalLabel: formatDisplay(result.total),
      accountsTotalLabel: formatDisplay(accountsBase),
      liquidTotalLabel: formatDisplay(liquidBase),
      nonLiquidTotalLabel: formatDisplay(nonLiquidBase),
      receivablesLabel: formatDisplay(totalReceivablesBase),
      payablesLabel: formatDisplay(totalPayablesBase),
      hasLoanBalance: totalReceivablesBase > 0n || totalPayablesBase > 0n,
      hasStockAccount: stockAccounts.length > 0,
      hasStockHoldings,
      stocksValueLabel: hasStockHoldings ? formatDisplay(stockSummary.totalValueBase) : null,
      stocksPnlLabel:
        hasStockHoldings && stockSummary.valuedCostBase > 0n
          ? `${formatSignedDisplay(stockSummary.unrealizedPnlBase, displayCurrency, usdBdt)}${stockSummary.unrealizedPnlPct ? ` (${stockSummary.unrealizedPnlPct})` : ''}`
          : null,
      stocksPnlTone:
        stockSummary.unrealizedPnlBase > 0n
          ? ('income' as const)
          : stockSummary.unrealizedPnlBase < 0n
            ? ('expense' as const)
            : ('neutral' as const),
      missingRates,
      ratesUpdatedAt: rates.data.updatedAt,
      pricesUpdatedAt: rates.data.pricesUpdatedAt,
      active: activeViews,
      groupedActive,
      archived: views.filter((a) => a.archived),
    }
  }, [accounts.data, loans.data, receivables.data, rates.data, displayCurrency])

  return {
    data,
    isPending: accounts.isPending || rates.isPending,
    isError: accounts.isError || rates.isError,
    refetch: () =>
      Promise.all([accounts.refetch(), loans.refetch(), receivables.refetch(), rates.refetch()]),
  }
}

export type AccountGroupView = {
  type: AccountType
  title: string
  icon: string
  color: string
  balanceLabel: string
  accounts: AccountView[]
}

export type MoneyAccountEntry =
  { kind: 'single'; account: AccountView } | { kind: 'group'; group: AccountGroupView }

/** One account-type group (all active accounts of `type`) for /accounts/group/[type]. */
export function useAccountGroup(type: AccountType | null) {
  const nw = useNetWorth()
  const group = useMemo<AccountGroupView | null>(() => {
    if (!type || !nw.data) return null
    const existing = nw.data.groupedActive.find(
      (e): e is { kind: 'group'; group: AccountGroupView } =>
        e.kind === 'group' && e.group.type === type,
    )
    if (existing) return existing.group
    const matching = nw.data.active.filter((a) => a.type === type)
    if (matching.length === 0) return null
    const meta = ACCOUNT_GROUP_META[type]
    return {
      type,
      title: meta.label,
      icon: meta.icon,
      color: meta.color,
      balanceLabel: matching.length === 1 ? matching[0]!.balanceLabel : '—',
      accounts: matching,
    }
  }, [type, nw.data])

  return {
    data: group,
    isPending: nw.isPending,
    isError: nw.isError,
    refetch: nw.refetch,
  }
}

/** One account with its labels, for the detail and reconcile screens. */
export function useRouteAccountView() {
  const account = useRouteAccount()
  const netWorthData = useNetWorth().data
  const rates = useRates().data
  const displayCurrency = useProfile().data?.display_currency ?? BASE_CURRENCY
  const view = useMemo(() => {
    if (!account.data) return account.data
    const all = [...(netWorthData?.active ?? []), ...(netWorthData?.archived ?? [])]
    return (
      all.find((a) => a.id === account.data?.id) ??
      toView(account.data, null, rates, displayCurrency)
    )
  }, [account.data, netWorthData, rates, displayCurrency])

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

/**
 * Soft-delete an account (F5). Removes it from accounts and net worth while keeping past
 * transactions and reports intact (shown as "Deleted account"). Supports Undo via toast.
 */
export function useDeleteAccount(account: Account | null | undefined) {
  const supabase = useSupabase()
  const router = useAppRouter()
  const haptics = useHaptics()
  const toast = useToast()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const [confirming, setConfirming] = useState(false)

  const invalidateAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.accounts(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.transactions(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.loans(userId) }),
    ])

  const restore = useMutation({
    mutationFn: async (accountId: string) => {
      const { error } = await supabase
        .from('accounts')
        .update({ deleted_at: null, updated_at: new Date().toISOString() })
        .eq('id', accountId)
      if (error) throw error
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
    onSettled: () => void invalidateAll(),
  })

  const mutation = useMutation({
    mutationFn: async () => {
      if (!account) return null
      const now = new Date().toISOString()
      const { error } = await supabase
        .from('accounts')
        .update({ deleted_at: now, updated_at: now })
        .eq('id', account.id)
      if (error) throw error
      return { id: account.id, name: account.name, archived: account.archived }
    },
    onSuccess: async (deleted) => {
      if (!deleted) return
      haptics.success()
      setConfirming(false)
      await invalidateAll()
      router.replace(deleted.archived ? ROUTES.accountsArchived : ROUTES.money)
      toast.show({
        message: `${deleted.name} deleted`,
        actionLabel: 'Undo',
        onAction: () => restore.mutate(deleted.id),
      })
    },
  })

  return {
    confirming,
    request: () => setConfirming(true),
    confirm: () => mutation.mutate(),
    cancel: () => {
      setConfirming(false)
      mutation.reset()
    },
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

/**
 * Drag-to-reorder for the pinned accounts strip on Home. Reorders the `showOnHome` subset
 * in-place within the full active accounts list and persists via `reorder_accounts` RPC.
 */
export function useReorderHomeAccounts() {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  const userId = useSession().session?.user.id
  const key = queryKeys.accounts(userId)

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

  function reorder(activeAccounts: Account[], fromHomeIndex: number, toHomeIndex: number) {
    if (fromHomeIndex === toHomeIndex) return
    const homeIds = activeAccounts.filter((a) => a.showOnHome).map((a) => a.id)
    if (
      fromHomeIndex < 0 ||
      toHomeIndex < 0 ||
      fromHomeIndex >= homeIds.length ||
      toHomeIndex >= homeIds.length
    ) {
      return
    }
    const nextHomeIds = [...homeIds]
    const [moved] = nextHomeIds.splice(fromHomeIndex, 1)
    if (!moved) return
    nextHomeIds.splice(toHomeIndex, 0, moved)

    let cursor = 0
    const nextAllIds = activeAccounts.map((a) => (a.showOnHome ? nextHomeIds[cursor++]! : a.id))
    mutation.mutate(nextAllIds)
  }

  return { reorder, isPending: mutation.isPending }
}

const AUTO_LIQUIDITY_DEBOUNCE_MS = 400
const AUTO_LIQUIDITY_STALE_MS = 10 * 60_000

export type AutoLiquidityStatus =
  'idle' | 'detecting' | 'ai' | 'disabled' | 'limited' | 'unavailable' | 'fallback'

async function requestAiAccountLiquidity({
  apiUrl,
  token,
  name,
  type,
  asset,
}: {
  apiUrl: string
  token: string
  name: string
  type: AccountType
  asset: string
}): Promise<ClassifyAccountResponse> {
  try {
    const response = await fetch(`${apiUrl}/api/ai/classify-account`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name, type, asset }),
    })
    if (!response.ok) return { status: 'unavailable' }
    return (await response.json()) as ClassifyAccountResponse
  } catch {
    return { status: 'unavailable' }
  }
}

/**
 * Auto liquidity classification for Add Account: calls `POST /api/ai/classify-account` live
 * after a ~400 ms pause and exposes `resolveNow` so tapping Add immediately still waits for AI.
 */
export function useAutoAccountLiquidity(
  name: string,
  type: AccountType,
  asset: string,
  enabled = true,
) {
  const { apiUrl = '' } = useServices()
  const { session } = useSession()
  const userId = session?.user.id
  const token = session?.access_token
  const queryClient = useQueryClient()
  const profile = useProfile()
  const cloudAi = profile.data?.cloud_ai_enabled ?? false

  const normalized = normalizeCategorizeNote(name)
  const debounced = useDebounced(normalized, AUTO_LIQUIDITY_DEBOUNCE_MS)
  const hasEnoughText = normalized.length >= MIN_CATEGORIZE_NOTE_LENGTH
  const canCallAi = Boolean(token) && cloudAi && enabled
  const readyToFetch = canCallAi && debounced.length >= MIN_CATEGORIZE_NOTE_LENGTH

  const query = useQuery({
    queryKey: queryKeys.aiAccountLiquidity(userId, type, debounced, asset),
    enabled: readyToFetch,
    staleTime: (q) => (q.state.data?.status === 'ok' ? AUTO_LIQUIDITY_STALE_MS : 0),
    retry: false,
    queryFn: () =>
      requestAiAccountLiquidity({ apiUrl, token: token ?? '', name: debounced, type, asset }),
  })

  const fallback = defaultAccountIsLiquid(type)
  const isWaitingDebounce = canCallAi && hasEnoughText && normalized !== debounced
  const isDetecting = isWaitingDebounce || (readyToFetch && query.isFetching)

  const resolved = useMemo((): { isLiquid: boolean; status: AutoLiquidityStatus } => {
    if (!enabled) return { isLiquid: fallback, status: 'idle' }
    if (profile.data && !cloudAi) return { isLiquid: fallback, status: 'disabled' }
    if (!hasEnoughText) return { isLiquid: fallback, status: 'idle' }
    if (isDetecting) return { isLiquid: fallback, status: 'detecting' }

    if (normalized === debounced && query.data) {
      if (query.data.status === 'ok') {
        return { isLiquid: query.data.isLiquid, status: 'ai' }
      }
      return { isLiquid: fallback, status: query.data.status }
    }
    return { isLiquid: fallback, status: 'fallback' }
  }, [
    enabled,
    fallback,
    profile.data,
    cloudAi,
    hasEnoughText,
    isDetecting,
    normalized,
    debounced,
    query.data,
  ])

  const resolveNow = useCallback(
    async (targetName: string, targetType: AccountType, targetAsset: string): Promise<boolean> => {
      const targetFallback = defaultAccountIsLiquid(targetType)
      const clean = normalizeCategorizeNote(targetName)
      if (!token || !cloudAi || clean.length < MIN_CATEGORIZE_NOTE_LENGTH) {
        return targetFallback
      }
      try {
        const key = queryKeys.aiAccountLiquidity(userId, targetType, clean, targetAsset)
        const cached = queryClient.getQueryData<ClassifyAccountResponse>(key)
        const data = await queryClient.fetchQuery({
          queryKey: key,
          staleTime: cached?.status === 'ok' ? AUTO_LIQUIDITY_STALE_MS : 0,
          queryFn: () =>
            requestAiAccountLiquidity({
              apiUrl,
              token,
              name: clean,
              type: targetType,
              asset: targetAsset,
            }),
        })
        if (data.status === 'ok') return data.isLiquid
        return targetFallback
      } catch {
        return targetFallback
      }
    },
    [token, cloudAi, userId, queryClient, apiUrl],
  )

  return {
    isLiquid: resolved.isLiquid,
    status: resolved.status,
    isDetecting,
    resolveNow,
  }
}

/** Updates an account's per-account low-balance alert threshold in BDT poisha (0n disables). */
export function useSetAccountLowBalanceThreshold() {
  const supabase = useSupabase()
  const invalidate = useInvalidateAccounts()

  return useMutation({
    mutationFn: async ({
      accountId,
      thresholdBase,
    }: {
      accountId: string
      thresholdBase: bigint
    }) => {
      const { error } = await supabase
        .from('accounts')
        .update({
          low_balance_threshold_base: Number(thresholdBase),
          updated_at: new Date().toISOString(),
        })
        .eq('id', accountId)
      if (error) throw error
    },
    onSuccess: invalidate,
  })
}

export { useInvalidateAccounts }
