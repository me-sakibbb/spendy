import {
  fetchDseStocks,
  requireBearerUser,
  searchUsStocks,
  type StockQuoteEntry,
} from '@/lib/markets'

/**
 * Live US (NYSE/NASDAQ/AMEX in USD) and DSE (Dhaka Stock Exchange in BDT) stock search & quotes.
 * No database seeding; reads directly from live market APIs.
 */
export async function GET(request: Request) {
  const auth = await requireBearerUser(request)
  if ('error' in auth) return auth.error

  const { searchParams } = new URL(request.url)
  const market = (searchParams.get('market') ?? 'US').toUpperCase()
  const q = (searchParams.get('q') ?? '').trim()

  try {
    let stocks: StockQuoteEntry[] = []
    if (market === 'DSE') {
      const allDse = await fetchDseStocks()
      if (q) {
        const lower = q.toLowerCase()
        const upper = q.toUpperCase()
        stocks = allDse
          .filter(
            (s) => s.ticker.toLowerCase().includes(lower) || s.name.toLowerCase().includes(lower),
          )
          .sort((a, b) => {
            const aRank = a.ticker === upper ? 0 : a.ticker.startsWith(upper) ? 1 : 2
            const bRank = b.ticker === upper ? 0 : b.ticker.startsWith(upper) ? 1 : 2
            return aRank - bRank
          })
          .slice(0, 60)
      } else {
        stocks = allDse.slice(0, 60)
      }
    } else if (market === 'ALL') {
      const [us, dseAll] = await Promise.all([
        searchUsStocks(q).catch(() => []),
        fetchDseStocks().catch(() => []),
      ])
      const lower = q.toLowerCase()
      const dse = q
        ? dseAll
            .filter(
              (s) => s.ticker.toLowerCase().includes(lower) || s.name.toLowerCase().includes(lower),
            )
            .slice(0, 25)
        : dseAll.slice(0, 20)
      stocks = [...us.slice(0, 25), ...dse]
    } else {
      stocks = await searchUsStocks(q)
    }

    return Response.json({ stocks })
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'Failed to load stocks' },
      { status: 502 },
    )
  }
}
