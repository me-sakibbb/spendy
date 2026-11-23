import { assetMarket, type AssetInfo } from '@spendy/core'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { queryKeys } from '../../lib/query-keys'
import { useServices } from '../../provider/services'
import { useAssets } from '../accounts/hooks'
import { UserError } from '../auth/errors'
import { useSession } from '../auth/session'

export type LiveBinanceCoin = {
  code: string
  name: string
  binanceSymbol: string | null
  priceUsdt: string
}

export type LiveStockQuote = {
  code: string
  ticker: string
  name: string
  market: 'US' | 'DSE'
  exchange: string
  marketSymbol: string
  currency: 'USD' | 'BDT'
  price: string
}

export type EnsureMarketAssetInput =
  | {
      kind: 'crypto'
      code: string
      name?: string
      binanceSymbol?: string | null
    }
  | {
      kind: 'stock'
      code: string
      ticker?: string
      name?: string
      market: 'US' | 'DSE'
      marketSymbol?: string
    }

const SIX_DECIMAL_COINS = new Set(['USDT', 'USDC', 'XRP', 'ADA', 'TRX'])

/** Infers the minor-unit scale for a live asset before it is saved into `public.assets`. */
export function inferMarketScale(code: string, known?: AssetInfo): number {
  if (known) return known.scale
  if (code === 'BDT' || code === 'USD') return 2
  const market = assetMarket(code)
  if (market === 'DSE') return 2
  if (market === 'US') return 4
  return SIX_DECIMAL_COINS.has(code) ? 6 : 8
}

/**
 * Live Binance spot coins (USDT pairs + USDT), read from Binance API via `/api/markets/binance`.
 * Falls back to any already-registered crypto rows in `assets` if the API is unreachable.
 */
export function useBinanceCoins() {
  const { apiUrl = '' } = useServices()
  const accessToken = useSession().session?.access_token
  const assets = useAssets()

  const query = useQuery({
    queryKey: queryKeys.binanceCoins,
    enabled: Boolean(accessToken),
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<LiveBinanceCoin[]> => {
      const res = await fetch(`${apiUrl}/api/markets/binance`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error ?? `Couldn't load Binance coins (${res.status})`)
      }
      const body = (await res.json()) as { coins?: LiveBinanceCoin[] }
      return body.coins ?? []
    },
  })

  const coins = useMemo<LiveBinanceCoin[]>(() => {
    if (query.data && query.data.length > 0) return query.data
    return (assets.data?.crypto ?? []).map((a) => ({
      code: a.code,
      name: a.name,
      binanceSymbol: a.binanceSymbol,
      priceUsdt: a.code === 'USDT' ? '1' : '',
    }))
  }, [query.data, assets.data?.crypto])

  const byCode = useMemo(() => new Map(coins.map((c) => [c.code, c])), [coins])

  return {
    coins,
    byCode,
    isPending: query.isPending && coins.length === 0,
    isFetching: query.isFetching,
    isError: query.isError && coins.length === 0,
    refetch: query.refetch,
  }
}

/**
 * Live US (NYSE/NASDAQ/AMEX in USD) and DSE (Dhaka Stock Exchange in BDT) stock search & quotes.
 * No seeding; fetches directly from `/api/markets/stocks`.
 */
export function useStockSearch(market: 'US' | 'DSE', query: string, enabled = true) {
  const { apiUrl = '' } = useServices()
  const accessToken = useSession().session?.access_token
  const [debounced, setDebounced] = useState(query.trim())

  useEffect(() => {
    const trimmed = query.trim()
    if (!trimmed) {
      setDebounced('')
      return
    }
    const timer = setTimeout(() => setDebounced(trimmed), 250)
    return () => clearTimeout(timer)
  }, [query])

  return useQuery({
    queryKey: queryKeys.stockSearch(market, debounced),
    enabled: Boolean(accessToken && enabled),
    staleTime: 2 * 60_000,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<LiveStockQuote[]> => {
      const params = new URLSearchParams({ market })
      if (debounced) params.set('q', debounced)
      const res = await fetch(`${apiUrl}/api/markets/stocks?${params.toString()}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error ?? `Couldn't load stocks (${res.status})`)
      }
      const body = (await res.json()) as { stocks?: LiveStockQuote[] }
      return body.stocks ?? []
    },
  })
}

/**
 * Registers a live Binance coin or US/DSE stock into `public.assets` (+ seeds its live price)
 * on demand before saving a holding or trade.
 */
export function useEnsureMarketAsset() {
  const { apiUrl = '' } = useServices()
  const accessToken = useSession().session?.access_token
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: EnsureMarketAssetInput) => {
      if (!accessToken) throw new UserError('Sign in required.')
      const res = await fetch(`${apiUrl}/api/markets/ensure-asset`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(input),
      })
      const body = (await res.json().catch(() => null)) as {
        code?: string
        scale?: number
        name?: string
        price?: string
        error?: string
      } | null
      if (!res.ok || !body?.code) {
        throw new UserError(body?.error ?? `Couldn't verify ${input.code}.`)
      }
      return body
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.assets }),
        queryClient.invalidateQueries({ queryKey: queryKeys.rates }),
      ])
    },
  })
}
