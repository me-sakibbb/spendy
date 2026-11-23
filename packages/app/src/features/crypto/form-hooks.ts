import {
  assetMarket,
  BASE_CURRENCY,
  baseRate,
  convertAssetAmount,
  dayKey,
  displayAssetCode,
  estimateTradeRealizedPnl,
  FIAT_CURRENCIES,
  formatDayHeading,
  formatMoney,
  formatTime,
  impliedRate,
  isStablecoin,
  parseAmount,
  toBaseAmount,
  toTypedAmount,
  tradeFormSchema,
  uuidv7,
  type AssetKind,
  type Rates,
  type StockPriceQuote,
  type TradeFormInput,
} from '@spendy/core'
import { useMutation } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import type { Trade, TradeDraft } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useZodForm } from '../../lib/use-zod-form'
import { useHaptics, useLedger, useServices } from '../../provider/services'
import { useAccounts, useAssets, useRates, type Account } from '../accounts/hooks'
import { errorMessage, UserError } from '../auth/errors'
import { useInvalidateLedger } from '../transactions/hooks'
import { useDeleteTrade } from './hooks'
import {
  inferMarketScale,
  useBinanceCoins,
  useEnsureMarketAsset,
  type LiveStockQuote,
} from './markets-hooks'

const abs = (n: bigint) => (n < 0n ? -n : n)

export type TradeDefaults = {
  accountId?: string
  fromAsset?: string
  toAsset?: string
}

function initialValues(
  existing: Trade | null,
  assetScale: (code: string) => number,
): TradeFormInput {
  if (!existing) {
    return {
      fromAccountId: '',
      fromAsset: '',
      toAccountId: '',
      toAsset: '',
      amount: '',
      receivedAmount: '',
      fee: '',
      occurredAt: new Date(),
      note: '',
      fromRate: '',
      toRate: '',
    }
  }
  const fromScale = assetScale(existing.out.asset)
  const toScale = assetScale(existing.in.asset)
  return {
    fromAccountId: existing.out.accountId,
    fromAsset: existing.out.asset,
    toAccountId: existing.in.accountId,
    toAsset: existing.in.asset,
    amount: toTypedAmount(abs(existing.out.amount), fromScale),
    receivedAmount: toTypedAmount(existing.in.amount, toScale),
    fee: existing.fee ? toTypedAmount(abs(existing.fee.amount), fromScale) : '',
    occurredAt: new Date(existing.out.occurredAt),
    note: existing.out.note ?? '',
    fromRate: '',
    toRate: '',
  }
}

/**
 * Unified crypto conversion & stock buy/sell trade editor (F36).
 * Supports Fiat <-> Crypto, Coin <-> Coin, and Fiat <-> US/DSE Stocks.
 * Automatically ensures live Binance coins or live stocks exist in `assets` before saving.
 */
export function useTradeEditor(existing: Trade | null, defaults?: TradeDefaults) {
  const router = useAppRouter()
  const ledger = useLedger()
  const haptics = useHaptics()
  const { randomBytes } = useServices()
  const invalidate = useInvalidateLedger()
  const accounts = useAccounts()
  const assets = useAssets()
  const rates = useRates()
  const binance = useBinanceCoins()
  const ensureAsset = useEnsureMarketAsset()
  const deletion = useDeleteTrade()

  const [staleEdit, setStaleEdit] = useState(false)
  const [feeEnabled, setFeeEnabled] = useState(Boolean(existing?.fee))
  const [initialized, setInitialized] = useState(Boolean(existing))
  const [pickedStocks, setPickedStocks] = useState<Record<string, LiveStockQuote>>({})

  const scaleOf = (code: string) => inferMarketScale(code, assets.data?.byCode.get(code))
  const kindOf = (code: string): AssetKind => {
    const known = assets.data?.byCode.get(code)
    if (known) return known.kind
    if (assetMarket(code) !== null) return 'stock'
    if (code === 'BDT' || code === 'USD') return 'fiat'
    if (binance.byCode.has(code)) return 'crypto'
    return 'fiat'
  }

  const form = useZodForm(tradeFormSchema, initialValues(existing, scaleOf))
  const {
    fromAccountId,
    fromAsset,
    toAccountId,
    toAsset,
    amount,
    receivedAmount,
    fee,
    occurredAt,
  } = form.watch()

  const accountOptions = useMemo(
    () =>
      (accounts.data ?? []).filter(
        (a) => !a.archived || a.id === existing?.out.accountId || a.id === existing?.in.accountId,
      ),
    [accounts.data, existing?.out.accountId, existing?.in.accountId],
  )

  const cryptoAccounts = useMemo(
    () => accountOptions.filter((a) => a.type === 'crypto_exchange'),
    [accountOptions],
  )
  const stockAccounts = useMemo(
    () => accountOptions.filter((a) => a.type === 'stock_broker'),
    [accountOptions],
  )

  // Determine whether this trade screen is operating in Stock mode vs Crypto mode.
  const isStockMode = useMemo(() => {
    if (existing) {
      return kindOf(existing.out.asset) === 'stock' || kindOf(existing.in.asset) === 'stock'
    }
    if (defaults?.accountId) {
      const acc = accountOptions.find((a) => a.id === defaults.accountId)
      if (acc?.type === 'stock_broker') return true
      if (acc?.type === 'crypto_exchange') return false
    }
    if (defaults?.fromAsset && assetMarket(defaults.fromAsset)) return true
    if (defaults?.toAsset && assetMarket(defaults.toAsset)) return true
    const fAcc = accountOptions.find((a) => a.id === fromAccountId)
    const tAcc = accountOptions.find((a) => a.id === toAccountId)
    return fAcc?.type === 'stock_broker' || tAcc?.type === 'stock_broker'
  }, [existing, defaults, accountOptions, fromAccountId, toAccountId])

  // Pick smart defaults once accounts load on a new conversion/trade.
  useEffect(() => {
    if (initialized || existing || accountOptions.length === 0) return

    const requestedAcc = defaults?.accountId
      ? accountOptions.find((a) => a.id === defaults.accountId)
      : undefined

    if (requestedAcc?.type === 'stock_broker') {
      const fiatAcc =
        accountOptions.find(
          (a) =>
            a.type !== 'crypto_exchange' &&
            a.type !== 'stock_broker' &&
            a.asset === requestedAcc.asset,
        ) ??
        accountOptions.find((a) => a.type !== 'crypto_exchange' && a.type !== 'stock_broker') ??
        requestedAcc

      if (defaults?.fromAsset && assetMarket(defaults.fromAsset)) {
        // Selling a specific stock holding
        form.setValue('fromAccountId', requestedAcc.id)
        form.setValue('fromAsset', defaults.fromAsset)
        form.setValue('toAccountId', fiatAcc.id)
        form.setValue('toAsset', fiatAcc.asset)
      } else {
        // Buying a stock into this brokerage
        const firstHeld = requestedAcc.holdings.find((h) => h.kind === 'stock' && h.balance > 0n)
        form.setValue('fromAccountId', fiatAcc.id)
        form.setValue('fromAsset', fiatAcc.asset)
        form.setValue('toAccountId', requestedAcc.id)
        form.setValue('toAsset', defaults?.toAsset ?? firstHeld?.asset ?? '')
      }
      setInitialized(true)
      return
    }

    const preferredCrypto =
      (requestedAcc?.type === 'crypto_exchange' ? requestedAcc : undefined) ?? cryptoAccounts[0]

    if (!preferredCrypto) return

    const fromA = defaults?.fromAsset ?? 'USDT'
    const toA = defaults?.toAsset ?? (fromA === 'BTC' ? 'USDT' : 'BTC')

    form.setValue('fromAccountId', preferredCrypto.id)
    form.setValue('fromAsset', fromA)
    form.setValue('toAccountId', preferredCrypto.id)
    form.setValue('toAsset', toA)
    setInitialized(true)
  }, [initialized, existing, accountOptions, cryptoAccounts, defaults, form])

  const fromAccount: Account | undefined = accountOptions.find((a) => a.id === fromAccountId)
  const toAccount: Account | undefined = accountOptions.find((a) => a.id === toAccountId)

  const fromScale = scaleOf(fromAsset || fromAccount?.asset || 'USDT')
  const toScale = scaleOf(toAsset || toAccount?.asset || 'BTC')

  const fromHolding = fromAccount?.holdings.find((h) => h.asset === fromAsset)
  const availableFromBalance =
    fromHolding?.balance ?? (fromAccount?.asset === fromAsset ? fromAccount.balance : 0n)
  const availableFromLabel = fromAsset
    ? formatMoney(availableFromBalance, fromAsset, fromScale)
    : null

  // Merge DB rates with live Binance/Stock picker prices so "Use live price" works immediately for brand-new assets.
  const effectiveRates = useMemo<Rates | null>(() => {
    if (!rates.data) return null
    const pricesUsdt: Record<string, string> = { ...rates.data.pricesUsdt }
    for (const coin of binance.coins) {
      if (coin.priceUsdt && !pricesUsdt[coin.code]) {
        pricesUsdt[coin.code] = coin.priceUsdt
      }
    }
    const stockPrices: Record<string, StockPriceQuote> = { ...(rates.data.stockPrices ?? {}) }
    for (const [code, quote] of Object.entries(pickedStocks)) {
      stockPrices[code] = { price: quote.price, currency: quote.currency }
    }
    return {
      usdBdt: rates.data.usdBdt,
      usdtBdt: rates.data.usdtBdt,
      pricesUsdt,
      stockPrices,
    }
  }, [rates.data, binance.coins, pickedStocks])

  const sentMinor = parseAmount(amount, fromScale)
  const receivedMinor = parseAmount(receivedAmount, toScale)

  const impliedRateLabel = useMemo(() => {
    if (!fromAsset || !toAsset || !sentMinor || !receivedMinor) return null
    const rate = impliedRate(sentMinor, fromScale, receivedMinor, toScale, 6)
    if (!rate) return null
    const fromDisp = displayAssetCode(fromAsset)
    const toDisp = displayAssetCode(toAsset)
    if (rate.startsWith('0.')) {
      const inverse = impliedRate(receivedMinor, toScale, sentMinor, fromScale, 4)
      return inverse ? `1 ${toDisp} = ${inverse} ${fromDisp}` : null
    }
    return `1 ${fromDisp} = ${rate} ${toDisp}`
  }, [fromAsset, toAsset, sentMinor, receivedMinor, fromScale, toScale])

  // Live estimated realized P&L preview when selling a crypto coin or stock (F34).
  const estimatedPnl = useMemo(() => {
    if (!sentMinor || sentMinor <= 0n || !receivedMinor || receivedMinor <= 0n) return null
    const fKind = fromAsset ? kindOf(fromAsset) : 'fiat'
    if (!fromAsset || isStablecoin(fromAsset) || (fKind !== 'crypto' && fKind !== 'stock')) {
      return null
    }
    if (!fromHolding || fromHolding.balance <= 0n || fromHolding.costBase <= 0n) return null

    let proceedsBase: bigint | null = null
    if (toAsset === BASE_CURRENCY) {
      proceedsBase = receivedMinor
    } else if (toAsset === 'USD' && effectiveRates?.usdBdt) {
      proceedsBase = toBaseAmount(receivedMinor, toScale, effectiveRates.usdBdt)
    } else if (effectiveRates) {
      const r = baseRate(fromAsset, effectiveRates)
      if (r) proceedsBase = toBaseAmount(sentMinor, fromScale, r)
    }
    if (proceedsBase === null) return null

    const est = estimateTradeRealizedPnl({
      holdingBalance: fromHolding.balance,
      holdingCostBase: fromHolding.costBase,
      sellQty: sentMinor,
      proceedsBase,
    })
    if (!est) return null
    const absPnl = est.realizedPnlBase < 0n ? -est.realizedPnlBase : est.realizedPnlBase
    const formatted = formatMoney(absPnl, BASE_CURRENCY, FIAT_CURRENCIES.BDT.scale)
    return {
      amount: est.realizedPnlBase,
      label:
        est.realizedPnlBase > 0n
          ? `+${formatted}`
          : est.realizedPnlBase < 0n
            ? `-${formatted}`
            : formatted,
      tone:
        est.realizedPnlBase > 0n
          ? ('income' as const)
          : est.realizedPnlBase < 0n
            ? ('expense' as const)
            : ('neutral' as const),
    }
  }, [
    sentMinor,
    receivedMinor,
    fromAsset,
    toAsset,
    fromScale,
    toScale,
    fromHolding,
    effectiveRates,
  ])

  const canFillLive = Boolean(
    effectiveRates && sentMinor && sentMinor > 0n && fromAsset && toAsset && fromAsset !== toAsset,
  )

  const fillLiveReceived = () => {
    if (!effectiveRates || !sentMinor || sentMinor <= 0n || !fromAsset || !toAsset) return
    const converted = convertAssetAmount({
      amount: sentMinor,
      fromAsset,
      fromScale,
      toAsset,
      toScale,
      rates: effectiveRates,
    })
    if (converted === null || converted <= 0n) return
    haptics.tap()
    form.setValue('receivedAmount', toTypedAmount(converted, toScale), { shouldValidate: true })
  }

  const fillMaxFrom = () => {
    if (availableFromBalance <= 0n) return
    haptics.tap()
    form.setValue('amount', toTypedAmount(availableFromBalance, fromScale), {
      shouldValidate: true,
    })
  }

  const swapSides = () => {
    haptics.tap()
    const prevFromAcc = form.getValues('fromAccountId')
    const prevFromAsset = form.getValues('fromAsset')
    const prevToAcc = form.getValues('toAccountId')
    const prevToAsset = form.getValues('toAsset')
    const prevAmt = form.getValues('amount')
    const prevRec = form.getValues('receivedAmount')
    form.setValue('fromAccountId', prevToAcc)
    form.setValue('fromAsset', prevToAsset)
    form.setValue('toAccountId', prevFromAcc)
    form.setValue('toAsset', prevFromAsset)
    form.setValue('amount', prevRec)
    form.setValue('receivedAmount', prevAmt)
  }

  const pickFromAccount = (id: string) => {
    const acc = accountOptions.find((a) => a.id === id)
    if (!acc) return
    form.setValue('fromAccountId', id, { shouldValidate: true })
    if (acc.type === 'crypto_exchange') {
      if (kindOf(fromAsset) !== 'crypto') {
        form.setValue('fromAsset', acc.asset, { shouldValidate: true })
      }
    } else if (acc.type === 'stock_broker') {
      if (kindOf(fromAsset) !== 'stock' && fromAsset !== acc.asset) {
        const held = acc.holdings.find((h) => h.kind === 'stock' && h.balance > 0n)
        form.setValue('fromAsset', held?.asset ?? acc.asset, { shouldValidate: true })
      }
    } else {
      form.setValue('fromAsset', acc.asset, { shouldValidate: true })
      // If To is also a plain fiat account, auto-switch To to a portfolio account.
      if (toAccount && toAccount.type !== 'crypto_exchange' && toAccount.type !== 'stock_broker') {
        if (isStockMode && stockAccounts[0]) {
          form.setValue('toAccountId', stockAccounts[0].id)
          const held = stockAccounts[0].holdings.find((h) => h.kind === 'stock' && h.balance > 0n)
          form.setValue('toAsset', held?.asset ?? '')
        } else if (cryptoAccounts[0]) {
          form.setValue('toAccountId', cryptoAccounts[0].id)
          form.setValue('toAsset', 'USDT')
        }
      }
    }
  }

  const pickToAccount = (id: string) => {
    const acc = accountOptions.find((a) => a.id === id)
    if (!acc) return
    form.setValue('toAccountId', id, { shouldValidate: true })
    if (acc.type === 'crypto_exchange') {
      if (kindOf(toAsset) !== 'crypto') {
        form.setValue('toAsset', fromAsset === 'BTC' ? 'USDT' : 'BTC', { shouldValidate: true })
      }
    } else if (acc.type === 'stock_broker') {
      if (kindOf(toAsset) !== 'stock' && toAsset !== acc.asset) {
        const held = acc.holdings.find((h) => h.kind === 'stock' && h.balance > 0n)
        form.setValue('toAsset', held?.asset ?? '', { shouldValidate: true })
      }
    } else {
      form.setValue('toAsset', acc.asset, { shouldValidate: true })
      if (
        fromAccount &&
        fromAccount.type !== 'crypto_exchange' &&
        fromAccount.type !== 'stock_broker'
      ) {
        if (isStockMode && stockAccounts[0]) {
          form.setValue('fromAccountId', stockAccounts[0].id)
          const held = stockAccounts[0].holdings.find((h) => h.kind === 'stock' && h.balance > 0n)
          form.setValue('fromAsset', held?.asset ?? stockAccounts[0].asset)
        } else if (cryptoAccounts[0]) {
          form.setValue('fromAccountId', cryptoAccounts[0].id)
          form.setValue('fromAsset', 'USDT')
        }
      }
    }
  }

  const pickStockAsset = (side: 'from' | 'to', quote: LiveStockQuote) => {
    setPickedStocks((prev) => ({ ...prev, [quote.code]: quote }))
    form.setValue(side === 'from' ? 'fromAsset' : 'toAsset', quote.code, { shouldValidate: true })
  }

  const save = useMutation({
    mutationFn: async (input: {
      values: {
        fromAccountId: string
        fromAsset: string
        toAccountId: string
        toAsset: string
        amount: string
        receivedAmount: string
        fee: string
        occurredAt: Date
        note: string
        fromRate: string
        toRate: string
      }
      feeEnabled: boolean
    }) => {
      const { values } = input
      const ensureSide = async (code: string) => {
        const known = assets.data?.byCode.get(code)
        if (known) return known.scale
        const market = assetMarket(code)
        if (market) {
          const quote = pickedStocks[code]
          const ensured = await ensureAsset.mutateAsync({
            kind: 'stock',
            code,
            ticker: quote?.ticker ?? displayAssetCode(code),
            name: quote?.name,
            market,
            marketSymbol: quote?.marketSymbol,
          })
          return typeof ensured.scale === 'number' ? ensured.scale : inferMarketScale(code)
        }
        if (code !== 'BDT' && code !== 'USD') {
          const live = binance.byCode.get(code)
          const ensured = await ensureAsset.mutateAsync({
            kind: 'crypto',
            code,
            name: live?.name,
            binanceSymbol: live?.binanceSymbol,
          })
          return typeof ensured.scale === 'number' ? ensured.scale : inferMarketScale(code)
        }
        return 2
      }

      const [fScale, tScale] = await Promise.all([
        ensureSide(values.fromAsset),
        ensureSide(values.toAsset),
      ])

      const minor = parseAmount(values.amount, fScale)
      if (minor === null || minor <= 0n) {
        throw new UserError(
          minor === null ? `Use at most ${fScale} decimal places.` : 'Enter the amount sold.',
        )
      }
      const received = parseAmount(values.receivedAmount, tScale)
      if (received === null || received <= 0n) {
        throw new UserError(
          received === null
            ? `Use at most ${tScale} decimal places.`
            : 'Enter the amount received.',
        )
      }

      let feeMinor = 0n
      if (input.feeEnabled && values.fee.trim()) {
        const parsedFee = parseAmount(values.fee, fScale)
        if (parsedFee === null) {
          throw new UserError(`Use at most ${fScale} decimal places for fee.`)
        }
        feeMinor = parsedFee
      }

      const newId = () => uuidv7(randomBytes(10))
      const draft: TradeDraft = {
        groupId: existing?.groupId ?? newId(),
        outId: existing?.out.id ?? newId(),
        inId: existing?.in.id ?? newId(),
        feeId: existing?.fee?.id ?? newId(),
        fromAccountId: values.fromAccountId,
        fromAsset: values.fromAsset,
        toAccountId: values.toAccountId,
        toAsset: values.toAsset,
        amount: minor,
        receivedAmount: received,
        fee: feeMinor,
        occurredAt: values.occurredAt.toISOString(),
        note: values.note,
        fromRate: values.fromRate || null,
        toRate: values.toRate || null,
        source: 'manual',
        updatedAt: new Date().toISOString(),
      }
      return ledger.saveTrade(draft)
    },
    onSuccess: async (applied) => {
      if (!applied) {
        setStaleEdit(true)
        return
      }
      haptics.success()
      await invalidate()
      router.back(existing ? ROUTES.activity : ROUTES.money)
    },
  })

  const submit = () =>
    void form.handleSubmit((values) => {
      const fKind = kindOf(values.fromAsset)
      const tKind = kindOf(values.toAsset)

      if (fKind !== 'crypto' && fKind !== 'stock' && tKind !== 'crypto' && tKind !== 'stock') {
        form.setError('toAsset', {
          message: 'At least one side must be crypto or a stock. Use Transfer for fiat moves.',
        })
        return
      }

      setStaleEdit(false)
      save.mutate({ values, feeEnabled })
    })()

  return {
    form,
    isLoading: accounts.isPending || assets.isPending,
    isStockMode,
    hasPortfolioAccount: cryptoAccounts.length > 0 || stockAccounts.length > 0,
    accountOptions,
    binanceCoins: binance.coins,
    binancePending: binance.isPending,
    fromAccount,
    toAccount,
    fromAccountId,
    toAccountId,
    fromAsset,
    toAsset,
    fromDisplayAsset: fromAsset ? displayAssetCode(fromAsset) : '',
    toDisplayAsset: toAsset ? displayAssetCode(toAsset) : '',
    availableFromBalance,
    availableFromLabel,
    impliedRateLabel,
    estimatedPnl,
    canFillLive,
    fillLiveReceived,
    fillMaxFrom,
    swapSides,
    pickFromAccount,
    pickToAccount,
    pickFromAsset: (code: string) => form.setValue('fromAsset', code, { shouldValidate: true }),
    pickToAsset: (code: string) => form.setValue('toAsset', code, { shouldValidate: true }),
    pickFromStock: (quote: LiveStockQuote) => pickStockAsset('from', quote),
    pickToStock: (quote: LiveStockQuote) => pickStockAsset('to', quote),
    feeEnabled,
    setFeeEnabled: (next: boolean) => {
      setFeeEnabled(next)
      if (!next) form.setValue('fee', '')
    },
    fee,
    occurredAt,
    occurredAtLabel: `${formatDayHeading(dayKey(occurredAt))}, ${formatTime(occurredAt)}`,
    setOccurredAt: (date: Date) => form.setValue('occurredAt', date, { shouldValidate: true }),
    maxDate: new Date(),
    submit,
    isSubmitting: save.isPending || ensureAsset.isPending,
    error: staleEdit
      ? 'This trade was changed on another device. Go back and open it again.'
      : save.error
        ? errorMessage(save.error)
        : null,
    canDelete: Boolean(existing),
    remove: () => {
      if (!existing) return
      deletion.remove(existing.groupId).catch(() => {})
      router.back(ROUTES.activity)
    },
    isDeleting: deletion.isPending,
  }
}

export type TradeEditor = ReturnType<typeof useTradeEditor>
