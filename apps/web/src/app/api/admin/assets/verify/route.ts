import { NextResponse } from 'next/server'

import { requireAdminApi } from '@/lib/admin/auth'

const BINANCE_TICKER_URL = 'https://api.binance.com/api/v3/ticker/price'
const SYMBOL_PATTERN = /^[A-Z0-9]{3,20}$/

/**
 * Verifies a Binance trading pair symbol (e.g. ETHUSDT) against Binance's public spot ticker API
 * before an admin adds or updates a coin in `assets` (F33).
 */
export async function GET(request: Request) {
  const auth = await requireAdminApi()
  if (auth.error) return auth.error

  const { searchParams } = new URL(request.url)
  const symbol = (searchParams.get('symbol') ?? '').trim().toUpperCase()
  if (!SYMBOL_PATTERN.test(symbol)) {
    return NextResponse.json(
      { error: 'Enter a valid Binance symbol like ETHUSDT' },
      { status: 400 },
    )
  }

  try {
    const res = await fetch(`${BINANCE_TICKER_URL}?symbol=${encodeURIComponent(symbol)}`, {
      cache: 'no-store',
    })
    if (!res.ok) {
      return NextResponse.json(
        { error: `Binance did not recognize ${symbol} (HTTP ${res.status})` },
        { status: 404 },
      )
    }
    const body = (await res.json()) as { symbol?: string; price?: string }
    if (!body.symbol || !body.price) {
      return NextResponse.json({ error: 'Unexpected Binance response' }, { status: 502 })
    }

    // Seed/refresh crypto_prices immediately so newly added coins show a live price right away.
    // Sent as a decimal string so Postgres parses exact numeric precision (T1).
    await auth.ctx.adminClient.from('crypto_prices').upsert({
      symbol: body.symbol,
      price_usdt: body.price as unknown as number,
      fetched_at: new Date().toISOString(),
    })

    return NextResponse.json({ symbol: body.symbol, price: body.price })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to reach Binance API' },
      { status: 502 },
    )
  }
}
