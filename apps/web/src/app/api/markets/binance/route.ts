import { fetchBinanceCoins, requireBearerUser } from '@/lib/markets'

/**
 * Live Binance spot coins list (USDT pairs + USDT), read directly from Binance's public API.
 * Authenticated via Supabase Bearer JWT so both web and mobile clients share this endpoint.
 */
export async function GET(request: Request) {
  const auth = await requireBearerUser(request)
  if ('error' in auth) return auth.error

  const { searchParams } = new URL(request.url)
  const q = (searchParams.get('q') ?? '').trim().toLowerCase()

  try {
    const all = await fetchBinanceCoins()
    const filtered = q
      ? all.filter((c) => c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
      : all
    return Response.json({ coins: filtered })
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'Failed to load Binance coins' },
      { status: 502 },
    )
  }
}
