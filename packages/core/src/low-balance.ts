import { isPortfolioAccount, type AccountType } from './accounts'

export const DEFAULT_LOW_CASH_THRESHOLD_BASE = 50_000n
export const DEFAULT_LOW_BKASH_THRESHOLD_BASE = 200_000n
export const DEFAULT_LOW_RAPID_PASS_THRESHOLD_BASE = 20_000n

const MS_PER_DAY = 86_400_000
const RECENCY_HALF_SCALE_DAYS = 180
const BKASH_RE = /bkash/i
const TRANSIT_PASS_RE = /rapid\s*pass|mrt\s*pass/i

/** Default low-balance alert threshold in BDT poisha for a new account (0 disables). */
export function defaultLowBalanceThresholdBase(type: AccountType, name: string): bigint {
  if (type === 'cash') return DEFAULT_LOW_CASH_THRESHOLD_BASE
  if (type === 'mobile_wallet' && BKASH_RE.test(name)) return DEFAULT_LOW_BKASH_THRESHOLD_BASE
  if (type === 'transit_card' || TRANSIT_PASS_RE.test(name)) {
    return DEFAULT_LOW_RAPID_PASS_THRESHOLD_BASE
  }
  return 0n
}

export type TransferPairEntry = {
  fromAccountId: string
  fromAsset: string
  toAccountId: string
  toAsset: string
  /** Optional unsigned minor units of `fromAsset` (used for transfer deduplication). */
  amount?: bigint
  occurredAt: string
}

export type LowBalanceAccountInput = {
  id: string
  name: string
  type: AccountType
  asset: string
  scale: number
  balance: bigint
  /** Balance converted to BDT poisha, or null if FX rate is unavailable. */
  balanceBase: bigint | null
  /** Alert threshold in BDT poisha; 0n disables the alert. */
  lowBalanceThresholdBase: bigint
  isLiquid: boolean
  archived: boolean
}

export type TopUpSuggestion = {
  fromAccountId: string
  fromAccountName: string
  fromAccountType: AccountType
  verb: string
  actionLabel: string
  fromHistory: boolean
}

export type LowBalanceAlert = {
  accountId: string
  accountName: string
  accountType: AccountType
  balanceBase: bigint
  thresholdBase: bigint
  ratio: number
  suggestion: TopUpSuggestion | null
}

/** Contextual transfer CTA label based on the source and destination account types. */
export function topUpActionLabel(
  from: { name: string; type: AccountType },
  to: { name: string; type: AccountType },
): { verb: string; actionLabel: string } {
  if (to.type === 'cash') {
    if (from.type === 'mobile_wallet') {
      return { verb: 'Cash out', actionLabel: `Cash out from ${from.name}` }
    }
    if (from.type === 'bank') {
      return { verb: 'Withdraw', actionLabel: `Withdraw from ${from.name}` }
    }
    return { verb: 'Transfer', actionLabel: `Transfer from ${from.name}` }
  }

  if (to.type === 'transit_card' || TRANSIT_PASS_RE.test(to.name)) {
    return { verb: 'Recharge', actionLabel: `Recharge from ${from.name}` }
  }

  if (to.type === 'mobile_wallet') {
    if (from.type === 'cash') {
      return from.name.trim().toLowerCase() === 'cash'
        ? { verb: 'Cash in', actionLabel: 'Cash in' }
        : { verb: 'Cash in', actionLabel: `Cash in from ${from.name}` }
    }
    if (from.type === 'bank') {
      return { verb: 'Add money', actionLabel: `Add from ${from.name}` }
    }
    if (from.type === 'mobile_wallet') {
      return { verb: 'Transfer', actionLabel: `Transfer from ${from.name}` }
    }
    return { verb: 'Top up', actionLabel: `Top up from ${from.name}` }
  }

  if (to.type === 'virtual_card') {
    return { verb: 'Top up', actionLabel: `Top up from ${from.name}` }
  }

  return { verb: 'Transfer', actionLabel: `Transfer from ${from.name}` }
}

/**
 * Picks the best source account to top up a low-balance account.
 * Prefers the most-used historical transfer source (weighted slightly by recency),
 * favoring currently funded sources; falls back to the highest-balance liquid account.
 */
export function suggestTopUpSource({
  target,
  accounts,
  transferPairs,
  nowMs = Date.now(),
}: {
  target: LowBalanceAccountInput
  accounts: readonly LowBalanceAccountInput[]
  transferPairs: readonly TransferPairEntry[]
  nowMs?: number
}): TopUpSuggestion | null {
  const eligible = accounts.filter(
    (a) => !a.archived && a.id !== target.id && !isPortfolioAccount(a.type),
  )
  if (eligible.length === 0) return null

  const byId = new Map(eligible.map((a) => [a.id, a]))
  const stats = new Map<
    string,
    { account: LowBalanceAccountInput; score: number; count: number; latestMs: number }
  >()

  for (const pair of transferPairs) {
    if (pair.toAccountId !== target.id) continue
    const source = byId.get(pair.fromAccountId)
    if (!source) continue

    const parsedMs = Date.parse(pair.occurredAt)
    const occurredMs = Number.isNaN(parsedMs) ? nowMs : parsedMs
    const ageDays = Math.max(0, (nowMs - occurredMs) / MS_PER_DAY)
    const weight = 0.5 + 0.5 * Math.exp(-ageDays / RECENCY_HALF_SCALE_DAYS)

    const current = stats.get(source.id)
    if (current) {
      current.score += weight
      current.count += 1
      if (occurredMs > current.latestMs) current.latestMs = occurredMs
    } else {
      stats.set(source.id, { account: source, score: weight, count: 1, latestMs: occurredMs })
    }
  }

  if (stats.size > 0) {
    const ranked = [...stats.values()].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      if (b.latestMs !== a.latestMs) return b.latestMs - a.latestMs
      if (b.count !== a.count) return b.count - a.count
      return a.account.id.localeCompare(b.account.id)
    })
    const best = ranked.find((r) => r.account.balance > 0n) ?? ranked[0]!
    const label = topUpActionLabel(best.account, target)
    return {
      fromAccountId: best.account.id,
      fromAccountName: best.account.name,
      fromAccountType: best.account.type,
      verb: label.verb,
      actionLabel: label.actionLabel,
      fromHistory: true,
    }
  }

  const liquid = eligible.filter((a) => a.isLiquid)
  const pool = liquid.length > 0 ? liquid : eligible
  const preferredType = (t: AccountType) => (t === 'bank' || t === 'mobile_wallet' ? 0 : 1)

  let fallback: LowBalanceAccountInput | null = null
  for (const acc of pool) {
    const hasFunds = acc.balanceBase !== null && acc.balanceBase > 0n
    if (!hasFunds) continue
    if (!fallback) {
      fallback = acc
      continue
    }
    const prevBase = fallback.balanceBase ?? 0n
    const nextBase = acc.balanceBase ?? 0n
    if (nextBase > prevBase) {
      fallback = acc
    } else if (nextBase === prevBase && preferredType(acc.type) < preferredType(fallback.type)) {
      fallback = acc
    }
  }

  const chosen = fallback ?? pool[0]
  if (!chosen) return null
  const label = topUpActionLabel(chosen, target)
  return {
    fromAccountId: chosen.id,
    fromAccountName: chosen.name,
    fromAccountType: chosen.type,
    verb: label.verb,
    actionLabel: label.actionLabel,
    fromHistory: false,
  }
}

/**
 * Computes active low-balance alerts ordered from most depleted to least depleted.
 */
export function computeLowBalanceAlerts({
  accounts,
  transferPairs,
  nowMs = Date.now(),
}: {
  accounts: readonly LowBalanceAccountInput[]
  transferPairs: readonly TransferPairEntry[]
  nowMs?: number
}): LowBalanceAlert[] {
  const alerts: LowBalanceAlert[] = []
  for (const account of accounts) {
    if (account.archived || account.lowBalanceThresholdBase <= 0n) continue
    if (account.balanceBase === null || account.balanceBase >= account.lowBalanceThresholdBase) {
      continue
    }
    const ratio = Number((account.balanceBase * 1000n) / account.lowBalanceThresholdBase) / 1000
    alerts.push({
      accountId: account.id,
      accountName: account.name,
      accountType: account.type,
      balanceBase: account.balanceBase,
      thresholdBase: account.lowBalanceThresholdBase,
      ratio,
      suggestion: suggestTopUpSource({ target: account, accounts, transferPairs, nowMs }),
    })
  }

  return alerts.sort((a, b) => a.ratio - b.ratio)
}
