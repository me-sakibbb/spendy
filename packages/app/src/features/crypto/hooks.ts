import {
  addHoldingFormSchema,
  addStockHoldingFormSchema,
  assetMarket,
  BASE_CURRENCY,
  convertMinorInverse,
  displayAssetCode,
  FIAT_CURRENCIES,
  formatMoney,
  formatRate,
  holdingMetrics,
  isStablecoin,
  multiplyRates,
  parseAmount,
  summarizeCryptoPortfolio,
  toBase,
  usdtUnitPrice,
  type AddHoldingFormValues,
  type AddStockHoldingFormValues,
  type CryptoHolding,
} from '@spendy/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import { queryKeys } from '../../lib/query-keys'
import { useZodForm } from '../../lib/use-zod-form'
import { useHaptics, useLedger, useSupabase } from '../../provider/services'
import { useAssets, useInvalidateAccounts, useRates, type Account } from '../accounts/hooks'
import { errorMessage, UserError } from '../auth/errors'
import { useSession } from '../auth/session'
import { useProfile } from '../profile/hooks'
import { useToast } from '../toast/toast'
import { useInvalidateLedger, useRemoveFromLists } from '../transactions/hooks'
import {
  inferMarketScale,
  useBinanceCoins,
  useEnsureMarketAsset,
  type LiveStockQuote,
} from './markets-hooks'

export type HoldingView = CryptoHolding & {
  displayCode: string
  market: 'US' | 'DSE' | null
  quantityLabel: string
  livePriceUsdtLabel: string | null
  livePriceQuoteLabel: string | null
  livePriceBaseLabel: string | null
  valueLabel: string
  avgCostUsdtLabel: string | null
  avgCostQuoteLabel: string | null
  avgCostBaseLabel: string | null
  costBasisLabel: string
  unrealizedPnlBase: bigint | null
  unrealizedPnlLabel: string | null
  unrealizedPnlPct: string | null
  pnlTone: 'income' | 'expense' | 'neutral'
  realizedPnlBase: bigint
  realizedPnlLabel: string | null
  realizedTone: 'income' | 'expense' | 'neutral'
  currentValueBase: bigint | null
  missingRate: boolean
}

function formatDisplay(base: bigint, displayCurrency: string, usdBdt: string | null): string {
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
  const formatted = formatDisplay(abs, displayCurrency, usdBdt)
  return base > 0n ? `+${formatted}` : base < 0n ? `-${formatted}` : formatted
}

function formatFreshness(iso: string | null): string {
  if (!iso) return 'Live prices'
  const diffMin = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000))
  if (diffMin < 1) return 'Live · just now'
  if (diffMin < 60) return `Live · ${diffMin}m ago`
  const diffHr = Math.round(diffMin / 60)
  return diffHr < 24 ? `Live · ${diffHr}h ago` : 'Live prices'
}

/** Realized P&L per asset on one portfolio account, summed from live `trade_out` legs (F34). */
function useAccountRealizedPnl(accountId: string) {
  const supabase = useSupabase()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: ['transactions', userId, 'realized-pnl', accountId] as const,
    enabled: Boolean(userId && accountId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('transactions')
        .select('asset, realized_pnl_base::text')
        .eq('account_id', accountId)
        .eq('kind', 'trade_out')
        .is('deleted_at', null)
        .not('realized_pnl_base', 'is', null)
      if (error) throw error
      const byAsset = new Map<string, bigint>()
      let total = 0n
      let count = 0
      for (const row of data) {
        if (!row.realized_pnl_base || isStablecoin(row.asset)) continue
        const pnl = BigInt(row.realized_pnl_base)
        total += pnl
        count += 1
        byAsset.set(row.asset, (byAsset.get(row.asset) ?? 0n) + pnl)
      }
      return { total, byAsset, count }
    },
  })
}

/**
 * Full portfolio summary and per-asset metrics for one crypto exchange or stock brokerage account.
 */
export function useCryptoPortfolio(account: Account) {
  const rates = useRates()
  const realized = useAccountRealizedPnl(account.id)
  const displayCurrency = useProfile().data?.display_currency ?? BASE_CURRENCY
  const isStockAccount = account.type === 'stock_broker'

  return useMemo(() => {
    const r = rates.data
    const usdBdt = r?.usdBdt ?? null

    const trackedHoldings = isStockAccount
      ? account.holdings.filter((h) => h.kind === 'stock')
      : account.holdings
    const cashHolding = isStockAccount
      ? (account.holdings.find((h) => h.asset === account.asset && h.kind === 'fiat') ?? null)
      : null
    const cashBalance = cashHolding?.balance ?? 0n
    const cashValueBase =
      r && cashBalance !== 0n ? toBase(cashBalance, account.asset, account.scale, r) : 0n

    const rawHoldings: CryptoHolding[] = trackedHoldings.map((h) => ({
      accountId: h.accountId,
      asset: h.asset,
      name: h.name,
      scale: h.scale,
      balance: h.balance,
      costBase: h.costBase,
    }))

    const summary = r
      ? summarizeCryptoPortfolio(rawHoldings, r)
      : {
          totalValueBase: 0n,
          valuedCostBase: 0n,
          totalCostBase: 0n,
          unrealizedPnlBase: 0n,
          unrealizedPnlPct: null,
          missingRates: [],
        }

    const realizedByAsset = realized.data?.byAsset ?? new Map<string, bigint>()
    const realizedTotal = realized.data?.total ?? 0n

    const views: HoldingView[] = rawHoldings
      .map((h) => {
        const m = r ? holdingMetrics(h, r) : null
        const coinRealized = realizedByAsset.get(h.asset) ?? 0n
        const pnlBase = m?.unrealizedPnlBase ?? null
        const pnlTone: HoldingView['pnlTone'] =
          pnlBase === null || pnlBase === 0n ? 'neutral' : pnlBase > 0n ? 'income' : 'expense'
        const realizedTone: HoldingView['realizedTone'] =
          coinRealized === 0n ? 'neutral' : coinRealized > 0n ? 'income' : 'expense'

        const livePriceQuoteLabel = m?.unitPriceQuote
          ? m.quoteCurrency === 'BDT'
            ? `৳${formatRate(m.unitPriceQuote, 2)}`
            : `$${formatRate(m.unitPriceQuote, 2)}`
          : null

        const avgCostQuoteLabel = m?.avgCostUsdPerUnit
          ? `$${formatRate(m.avgCostUsdPerUnit, 2)}`
          : m?.avgCostUsdtPerUnit
            ? `$${formatRate(m.avgCostUsdtPerUnit, 2)}`
            : m?.quoteCurrency === 'BDT' && m?.avgCostBasePerUnit
              ? `৳${formatRate(m.avgCostBasePerUnit, 2)}`
              : null

        return {
          ...h,
          displayCode: displayAssetCode(h.asset),
          market: assetMarket(h.asset),
          quantityLabel: formatMoney(h.balance, h.asset, h.scale),
          livePriceUsdtLabel: m?.unitPriceUsdt ? `$${formatRate(m.unitPriceUsdt, 2)}` : null,
          livePriceQuoteLabel,
          livePriceBaseLabel:
            m?.unitPriceBase && m.quoteCurrency !== 'BDT'
              ? `৳${formatRate(m.unitPriceBase, 2)}`
              : null,
          valueLabel:
            m?.currentValueBase !== null && m?.currentValueBase !== undefined
              ? formatDisplay(m.currentValueBase, displayCurrency, usdBdt)
              : formatMoney(h.balance, h.asset, h.scale),
          avgCostUsdtLabel: m?.avgCostUsdtPerUnit
            ? `$${formatRate(m.avgCostUsdtPerUnit, 2)}`
            : null,
          avgCostQuoteLabel,
          avgCostBaseLabel: m?.avgCostBasePerUnit
            ? `৳${formatRate(m.avgCostBasePerUnit, 2)}`
            : null,
          costBasisLabel: formatDisplay(h.costBase, displayCurrency, usdBdt),
          unrealizedPnlBase: pnlBase,
          unrealizedPnlLabel:
            pnlBase !== null && h.costBase > 0n
              ? formatSignedDisplay(pnlBase, displayCurrency, usdBdt)
              : null,
          unrealizedPnlPct: m?.unrealizedPnlPct ?? null,
          pnlTone,
          realizedPnlBase: coinRealized,
          realizedPnlLabel:
            coinRealized !== 0n ? formatSignedDisplay(coinRealized, displayCurrency, usdBdt) : null,
          realizedTone,
          currentValueBase: m?.currentValueBase ?? null,
          missingRate: m?.missingRate ?? false,
        }
      })
      .sort((a, b) => {
        const av = a.currentValueBase ?? -1n
        const bv = b.currentValueBase ?? -1n
        if (av !== bv) return bv > av ? 1 : -1
        return a.displayCode.localeCompare(b.displayCode)
      })

    const activeHoldings = views.filter((h) => h.balance !== 0n)
    const zeroHoldings = views.filter((h) => h.balance === 0n && h.realizedPnlBase !== 0n)
    const combinedTotalBase = summary.totalValueBase + (cashValueBase ?? 0n)

    const totalUsdtLabel =
      usdBdt && combinedTotalBase > 0n
        ? `≈ ${formatMoney(
            convertMinorInverse(
              combinedTotalBase,
              FIAT_CURRENCIES.BDT.scale,
              usdBdt,
              FIAT_CURRENCIES.USD.scale,
            ),
            'USD',
            FIAT_CURRENCIES.USD.scale,
          )}`
        : null

    const unrealizedTone: HoldingView['pnlTone'] =
      summary.unrealizedPnlBase > 0n
        ? 'income'
        : summary.unrealizedPnlBase < 0n
          ? 'expense'
          : 'neutral'
    const realizedTone: HoldingView['pnlTone'] =
      realizedTotal > 0n ? 'income' : realizedTotal < 0n ? 'expense' : 'neutral'

    return {
      activeHoldings,
      zeroHoldings,
      cashBalance,
      cashLabel:
        isStockAccount && cashBalance !== 0n
          ? formatMoney(cashBalance, account.asset, account.scale)
          : null,
      totalValueLabel: formatDisplay(combinedTotalBase, displayCurrency, usdBdt),
      totalUsdtLabel,
      costBasisLabel: formatDisplay(summary.totalCostBase, displayCurrency, usdBdt),
      hasCostBasis: summary.valuedCostBase > 0n,
      unrealizedPnlLabel: formatSignedDisplay(summary.unrealizedPnlBase, displayCurrency, usdBdt),
      unrealizedPnlPct: summary.unrealizedPnlPct,
      unrealizedTone,
      hasRealizedPnl: (realized.data?.count ?? 0) > 0,
      realizedPnlLabel: formatSignedDisplay(realizedTotal, displayCurrency, usdBdt),
      realizedTone,
      missingRates: summary.missingRates.map(displayAssetCode),
      freshnessLabel: formatFreshness(r?.pricesUpdatedAt ?? r?.updatedAt ?? null),
      isLoading: rates.isPending,
    }
  }, [
    account.asset,
    account.holdings,
    account.scale,
    displayCurrency,
    isStockAccount,
    rates.data,
    rates.isPending,
    realized.data,
  ])
}

function normalizeDecimalInput(raw: string): string {
  const cleaned = raw.trim().replace(/,/g, '')
  if (!cleaned) return ''
  const withLeadingZero = cleaned.startsWith('.') ? `0${cleaned}` : cleaned
  return withLeadingZero.endsWith('.') ? withLeadingZero.slice(0, -1) : withLeadingZero
}

/** Add an existing crypto holding to a Binance / crypto exchange account (F33, F34). */
export function useAddHolding(account: Account, onSaved: () => void) {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  const haptics = useHaptics()
  const invalidateAccounts = useInvalidateAccounts()
  const invalidateLedger = useInvalidateLedger()
  const assets = useAssets()
  const rates = useRates()
  const binance = useBinanceCoins()
  const ensureAsset = useEnsureMarketAsset()

  const defaultAsset =
    binance.coins.find((c) => c.code === 'BTC')?.code ?? binance.coins[0]?.code ?? 'BTC'

  const form = useZodForm(addHoldingFormSchema, {
    asset: defaultAsset,
    quantity: '',
    costCurrency: 'USDT',
    avgBuyPrice: '',
    note: '',
  })

  const selectedCode = form.watch('asset')
  const costCurrency = form.watch('costCurrency')
  const selectedLive = binance.byCode.get(selectedCode)
  const selectedAsset = assets.data?.byCode.get(selectedCode)
  const existingHolding = account.holdings.find((h) => h.asset === selectedCode)

  const cryptoBdt = rates.data?.usdtBdt ?? rates.data?.usdBdt ?? null
  const livePriceUsdt =
    selectedLive?.priceUsdt || (rates.data ? usdtUnitPrice(selectedCode, rates.data) : null)
  const livePriceBase = cryptoBdt && livePriceUsdt ? multiplyRates(livePriceUsdt, cryptoBdt) : null

  const fillLivePrice = () => {
    const price = costCurrency === 'USDT' ? livePriceUsdt : livePriceBase
    if (!price) return
    haptics.tap()
    form.setValue('avgBuyPrice', formatRate(price, 4), { shouldValidate: true })
  }

  const mutation = useMutation({
    mutationFn: async (values: AddHoldingFormValues) => {
      const code = values.asset.trim().toUpperCase()
      const known = assets.data?.byCode.get(code)
      let effectiveScale = existingHolding?.scale ?? inferMarketScale(code, known)

      if (!known) {
        const live = binance.byCode.get(code)
        const ensured = await ensureAsset.mutateAsync({
          kind: 'crypto',
          code,
          name: live?.name,
          binanceSymbol: live?.binanceSymbol,
        })
        if (typeof ensured.scale === 'number') effectiveScale = ensured.scale
      }

      const qtyInput = normalizeDecimalInput(values.quantity)
      const addedQty = parseAmount(qtyInput, effectiveScale)
      if (addedQty === null || addedQty <= 0n) {
        throw new UserError(`Enter a positive quantity (at most ${effectiveScale} decimal places).`)
      }

      let rateToBase: string | undefined
      const priceStr = normalizeDecimalInput(values.avgBuyPrice)
      if (priceStr) {
        if (!/^\d{1,18}(?:\.\d{1,12})?$/.test(priceStr) || !/[1-9]/.test(priceStr)) {
          throw new UserError('Enter a valid positive buy price.')
        }
        if (values.costCurrency === 'BDT') {
          rateToBase = priceStr
        } else {
          const cachedRates = queryClient.getQueryData<{
            usdBdt?: string | null
            usdtBdt?: string | null
          }>(queryKeys.rates)
          let usdtBdt =
            cachedRates?.usdtBdt ?? cachedRates?.usdBdt ?? rates.data?.usdtBdt ?? rates.data?.usdBdt
          if (!usdtBdt) {
            const { data: fxRows } = await supabase
              .from('fx_rates')
              .select('base, rate::text')
              .in('base', ['USDT', 'USD'])
              .eq('quote', 'BDT')
            usdtBdt =
              fxRows?.find((r) => r.base === 'USDT')?.rate ??
              fxRows?.find((r) => r.base === 'USD')?.rate ??
              null
          }
          if (!usdtBdt) {
            throw new UserError('USDT/BDT rate not loaded yet; enter price in BDT instead.')
          }
          rateToBase = multiplyRates(priceStr, usdtBdt)
        }
      }

      const nextBalance = (existingHolding?.balance ?? 0n) + addedQty
      const { error } = await supabase.rpc('reconcile_account', {
        p_account_id: account.id,
        p_actual_balance: nextBalance.toString(),
        p_note: values.note.trim() || `Added ${code} holding`,
        p_asset: code,
        p_rate_to_base: rateToBase,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      haptics.success()
      await Promise.all([invalidateAccounts(), invalidateLedger()])
      form.reset({
        asset: selectedCode,
        quantity: '',
        costCurrency,
        avgBuyPrice: '',
        note: '',
      })
      onSaved()
    },
  })

  return {
    form,
    binanceCoins: binance.coins,
    binancePending: binance.isPending,
    selectedName: selectedLive?.name ?? selectedAsset?.name ?? null,
    selectedCode,
    costCurrency,
    existingBalanceLabel:
      existingHolding && existingHolding.balance > 0n
        ? formatMoney(existingHolding.balance, existingHolding.asset, existingHolding.scale)
        : null,
    livePriceLabel:
      costCurrency === 'USDT'
        ? livePriceUsdt
          ? `$${formatRate(livePriceUsdt, 2)}`
          : null
        : livePriceBase
          ? `৳${formatRate(livePriceBase, 2)}`
          : null,
    fillLivePrice,
    submit: () => void form.handleSubmit((values) => mutation.mutate(values))(),
    isSubmitting: mutation.isPending || ensureAsset.isPending,
    error: mutation.error ? errorMessage(mutation.error) : null,
  }
}

/** Add an existing US or DSE stock holding to a Stock brokerage account with optional avg buy price. */
export function useAddStockHolding(account: Account, onSaved: () => void) {
  const supabase = useSupabase()
  const queryClient = useQueryClient()
  const haptics = useHaptics()
  const invalidateAccounts = useInvalidateAccounts()
  const invalidateLedger = useInvalidateLedger()
  const assets = useAssets()
  const rates = useRates()
  const ensureAsset = useEnsureMarketAsset()
  const [selectedQuote, setSelectedQuote] = useState<LiveStockQuote | null>(null)

  const form = useZodForm(addStockHoldingFormSchema, {
    asset: '',
    quantity: '',
    costCurrency: account.asset === 'BDT' ? 'BDT' : 'USD',
    avgBuyPrice: '',
    note: '',
  })

  const selectedCode = form.watch('asset')
  const costCurrency = form.watch('costCurrency')
  const selectedMarket = selectedQuote?.market ?? assetMarket(selectedCode)
  const selectedAsset = assets.data?.byCode.get(selectedCode)
  const existingHolding = account.holdings.find((h) => h.asset === selectedCode)

  const pickStock = (quote: LiveStockQuote) => {
    setSelectedQuote(quote)
    form.setValue('asset', quote.code, { shouldValidate: true })
    form.setValue('costCurrency', quote.currency, { shouldValidate: true })
    form.setValue('avgBuyPrice', '')
  }

  const usdBdt = rates.data?.usdBdt ?? null
  const stockRate = rates.data?.stockPrices?.[selectedCode]
  const nativePrice = selectedQuote?.price ?? stockRate?.price ?? null
  const nativeCurrency =
    selectedQuote?.currency ?? stockRate?.currency ?? (selectedMarket === 'DSE' ? 'BDT' : 'USD')

  const livePriceUsd = nativeCurrency === 'USD' ? nativePrice : null
  const livePriceBase =
    nativePrice === null
      ? null
      : nativeCurrency === 'BDT'
        ? nativePrice
        : usdBdt
          ? multiplyRates(nativePrice, usdBdt)
          : null

  const fillLivePrice = () => {
    const price = costCurrency === 'USD' ? livePriceUsd : livePriceBase
    if (!price) return
    haptics.tap()
    form.setValue('avgBuyPrice', formatRate(price, 4), { shouldValidate: true })
  }

  const mutation = useMutation({
    mutationFn: async (values: AddStockHoldingFormValues) => {
      const code = values.asset.trim().toUpperCase()
      const market = assetMarket(code)
      if (!market) throw new UserError('Pick a US or DSE stock first.')

      const known = assets.data?.byCode.get(code)
      let effectiveScale = existingHolding?.scale ?? inferMarketScale(code, known)

      if (!known) {
        const ensured = await ensureAsset.mutateAsync({
          kind: 'stock',
          code,
          ticker: selectedQuote?.ticker ?? displayAssetCode(code),
          name: selectedQuote?.name,
          market,
          marketSymbol: selectedQuote?.marketSymbol,
        })
        if (typeof ensured.scale === 'number') effectiveScale = ensured.scale
      }

      const qtyInput = normalizeDecimalInput(values.quantity)
      const addedQty = parseAmount(qtyInput, effectiveScale)
      if (addedQty === null || addedQty <= 0n) {
        throw new UserError(
          `Enter a positive share count (at most ${effectiveScale} decimal places).`,
        )
      }

      let rateToBase: string | undefined
      const priceStr = normalizeDecimalInput(values.avgBuyPrice)
      if (priceStr) {
        if (!/^\d{1,18}(?:\.\d{1,12})?$/.test(priceStr) || !/[1-9]/.test(priceStr)) {
          throw new UserError('Enter a valid positive buy price.')
        }
        if (values.costCurrency === 'BDT') {
          rateToBase = priceStr
        } else {
          const cachedRates = queryClient.getQueryData<{ usdBdt?: string | null }>(queryKeys.rates)
          let effectiveUsdBdt = cachedRates?.usdBdt ?? usdBdt
          if (!effectiveUsdBdt) {
            const { data: fxRow } = await supabase
              .from('fx_rates')
              .select('rate::text')
              .eq('base', 'USD')
              .eq('quote', 'BDT')
              .maybeSingle()
            effectiveUsdBdt = fxRow?.rate ?? null
          }
          if (!effectiveUsdBdt) {
            throw new UserError('USD/BDT rate not loaded yet; enter price in BDT instead.')
          }
          rateToBase = multiplyRates(priceStr, effectiveUsdBdt)
        }
      }

      const nextBalance = (existingHolding?.balance ?? 0n) + addedQty
      const { error } = await supabase.rpc('reconcile_account', {
        p_account_id: account.id,
        p_actual_balance: nextBalance.toString(),
        p_note: values.note.trim() || `Added ${displayAssetCode(code)} holding`,
        p_asset: code,
        p_rate_to_base: rateToBase,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      haptics.success()
      await Promise.all([invalidateAccounts(), invalidateLedger()])
      form.reset({
        asset: selectedCode,
        quantity: '',
        costCurrency,
        avgBuyPrice: '',
        note: '',
      })
      onSaved()
    },
  })

  return {
    form,
    selectedCode,
    selectedDisplayCode: selectedCode ? displayAssetCode(selectedCode) : '',
    selectedName: selectedQuote?.name ?? selectedAsset?.name ?? null,
    selectedMarket,
    selectedExchange: selectedQuote?.exchange ?? (selectedMarket === 'DSE' ? 'DSEBD' : null),
    costCurrency,
    pickStock,
    existingBalanceLabel:
      existingHolding && existingHolding.balance > 0n
        ? formatMoney(existingHolding.balance, existingHolding.asset, existingHolding.scale)
        : null,
    livePriceLabel:
      costCurrency === 'USD'
        ? livePriceUsd
          ? `$${formatRate(livePriceUsd, 2)}`
          : null
        : livePriceBase
          ? `৳${formatRate(livePriceBase, 2)}`
          : null,
    fillLivePrice,
    submit: () => void form.handleSubmit((values) => mutation.mutate(values))(),
    isSubmitting: mutation.isPending || ensureAsset.isPending,
    error: mutation.error ? errorMessage(mutation.error) : null,
  }
}

/** One crypto/stock trade by its `group_id` (out, in, optional fee), for the edit screen (F36). */
export function useTrade(groupId: string | null | undefined) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id

  return useQuery({
    queryKey: queryKeys.trade(userId, groupId ?? undefined),
    enabled: Boolean(userId && groupId),
    queryFn: () => ledger.getTrade(groupId!),
  })
}

/** Soft-delete a trade group with optimistic removal and an Undo toast (F36). */
export function useDeleteTrade() {
  const ledger = useLedger()
  const invalidate = useInvalidateLedger()
  const removeFromLists = useRemoveFromLists()
  const toast = useToast()

  const restore = useMutation({
    mutationFn: (groupId: string) => ledger.restoreTrade(groupId, new Date().toISOString()),
    onError: (err) => toast.show({ message: errorMessage(err) }),
    onSettled: invalidate,
  })

  const remove = useMutation({
    mutationFn: (groupId: string) => ledger.deleteTrade(groupId, new Date().toISOString()),
    onMutate: (groupId) => removeFromLists((t) => t.groupId === groupId),
    onSuccess: (deleted, groupId) => {
      if (!deleted) return
      toast.show({
        message: 'Trade deleted',
        actionLabel: 'Undo',
        onAction: () => restore.mutate(groupId),
      })
    },
    onError: (err) => toast.show({ message: errorMessage(err) }),
    onSettled: invalidate,
  })

  return {
    remove: (groupId: string) => remove.mutateAsync(groupId),
    isPending: remove.isPending,
  }
}
