import { describe, expect, it } from 'vitest'

import {
  computeLowBalanceAlerts,
  DEFAULT_LOW_BKASH_THRESHOLD_BASE,
  DEFAULT_LOW_CASH_THRESHOLD_BASE,
  DEFAULT_LOW_RAPID_PASS_THRESHOLD_BASE,
  defaultLowBalanceThresholdBase,
  suggestTopUpSource,
  topUpActionLabel,
  type LowBalanceAccountInput,
  type TransferPairEntry,
} from './low-balance'

const NOW = Date.parse('2026-12-24T00:00:00Z')
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString()

function makeAccount(
  overrides: Partial<LowBalanceAccountInput> & Pick<LowBalanceAccountInput, 'id' | 'name' | 'type'>,
): LowBalanceAccountInput {
  const balance = overrides.balance ?? 100_000n
  return {
    asset: 'BDT',
    scale: 2,
    balance,
    balanceBase: overrides.balanceBase !== undefined ? overrides.balanceBase : balance,
    lowBalanceThresholdBase: 0n,
    isLiquid: true,
    archived: false,
    ...overrides,
  }
}

function makePair(fromAccountId: string, toAccountId: string, days: number): TransferPairEntry {
  return {
    fromAccountId,
    fromAsset: 'BDT',
    toAccountId,
    toAsset: 'BDT',
    occurredAt: daysAgo(days),
  }
}

describe('defaultLowBalanceThresholdBase', () => {
  it('sets defaults for Cash, bKash, and Rapid Pass / transit cards only', () => {
    expect(defaultLowBalanceThresholdBase('cash', 'Cash')).toBe(DEFAULT_LOW_CASH_THRESHOLD_BASE)
    expect(defaultLowBalanceThresholdBase('mobile_wallet', 'bKash')).toBe(
      DEFAULT_LOW_BKASH_THRESHOLD_BASE,
    )
    expect(defaultLowBalanceThresholdBase('mobile_wallet', 'My bkash personal')).toBe(
      DEFAULT_LOW_BKASH_THRESHOLD_BASE,
    )
    expect(defaultLowBalanceThresholdBase('mobile_wallet', 'Nagad')).toBe(0n)
    expect(defaultLowBalanceThresholdBase('transit_card', 'Rapid Pass')).toBe(
      DEFAULT_LOW_RAPID_PASS_THRESHOLD_BASE,
    )
    expect(defaultLowBalanceThresholdBase('custom', 'MRT Pass')).toBe(
      DEFAULT_LOW_RAPID_PASS_THRESHOLD_BASE,
    )
    expect(defaultLowBalanceThresholdBase('bank', 'City Bank')).toBe(0n)
  })
})

describe('topUpActionLabel', () => {
  it('returns contextual verbs and labels for common account pairs', () => {
    expect(
      topUpActionLabel({ name: 'bKash', type: 'mobile_wallet' }, { name: 'Cash', type: 'cash' }),
    ).toEqual({ verb: 'Cash out', actionLabel: 'Cash out from bKash' })

    expect(
      topUpActionLabel({ name: 'City Bank', type: 'bank' }, { name: 'Cash', type: 'cash' }),
    ).toEqual({ verb: 'Withdraw', actionLabel: 'Withdraw from City Bank' })

    expect(
      topUpActionLabel(
        { name: 'Cash', type: 'cash' },
        { name: 'Rapid Pass', type: 'transit_card' },
      ),
    ).toEqual({ verb: 'Recharge', actionLabel: 'Recharge from Cash' })

    expect(
      topUpActionLabel(
        { name: 'bKash', type: 'mobile_wallet' },
        { name: 'Rapid Pass', type: 'transit_card' },
      ),
    ).toEqual({ verb: 'Recharge', actionLabel: 'Recharge from bKash' })

    expect(
      topUpActionLabel(
        { name: 'City Bank', type: 'bank' },
        { name: 'bKash', type: 'mobile_wallet' },
      ),
    ).toEqual({ verb: 'Add money', actionLabel: 'Add from City Bank' })

    expect(
      topUpActionLabel({ name: 'Cash', type: 'cash' }, { name: 'bKash', type: 'mobile_wallet' }),
    ).toEqual({ verb: 'Cash in', actionLabel: 'Cash in' })
  })
})

describe('suggestTopUpSource', () => {
  const cash = makeAccount({ id: 'cash', name: 'Cash', type: 'cash', balance: 20_000n })
  const bkash = makeAccount({
    id: 'bkash',
    name: 'bKash',
    type: 'mobile_wallet',
    balance: 500_000n,
  })
  const bank = makeAccount({ id: 'bank', name: 'City Bank', type: 'bank', balance: 2_000_000n })
  const rapid = makeAccount({
    id: 'rapid',
    name: 'Rapid Pass',
    type: 'transit_card',
    balance: 5_000n,
  })
  const crypto = makeAccount({
    id: 'binance',
    name: 'Binance',
    type: 'crypto_exchange',
    isLiquid: false,
    balance: 9_000_000n,
  })

  it('picks the most-used historical transfer source', () => {
    const pairs = [
      makePair('bkash', 'cash', 3),
      makePair('bkash', 'cash', 12),
      makePair('bkash', 'cash', 25),
      makePair('bank', 'cash', 1),
    ]
    const suggestion = suggestTopUpSource({
      target: cash,
      accounts: [cash, bkash, bank, rapid, crypto],
      transferPairs: pairs,
      nowMs: NOW,
    })
    expect(suggestion).toMatchObject({
      fromAccountId: 'bkash',
      actionLabel: 'Cash out from bKash',
      fromHistory: true,
    })
  })

  it('prefers a funded historical source when the top source is empty', () => {
    const emptyBkash = makeAccount({
      id: 'bkash',
      name: 'bKash',
      type: 'mobile_wallet',
      balance: 0n,
    })
    const pairs = [
      makePair('bkash', 'cash', 2),
      makePair('bkash', 'cash', 4),
      makePair('bank', 'cash', 10),
    ]
    const suggestion = suggestTopUpSource({
      target: cash,
      accounts: [cash, emptyBkash, bank],
      transferPairs: pairs,
      nowMs: NOW,
    })
    expect(suggestion).toMatchObject({
      fromAccountId: 'bank',
      actionLabel: 'Withdraw from City Bank',
      fromHistory: true,
    })
  })

  it('breaks equal frequency ties by recency', () => {
    const pairs = [makePair('bkash', 'cash', 30), makePair('bank', 'cash', 2)]
    const suggestion = suggestTopUpSource({
      target: cash,
      accounts: [cash, bkash, bank],
      transferPairs: pairs,
      nowMs: NOW,
    })
    expect(suggestion).toMatchObject({
      fromAccountId: 'bank',
      actionLabel: 'Withdraw from City Bank',
      fromHistory: true,
    })
  })

  it('falls back to highest-balance liquid non-portfolio account without history', () => {
    const suggestion = suggestTopUpSource({
      target: rapid,
      accounts: [cash, bkash, bank, rapid, crypto],
      transferPairs: [],
      nowMs: NOW,
    })
    expect(suggestion).toMatchObject({
      fromAccountId: 'bank',
      actionLabel: 'Recharge from City Bank',
      fromHistory: false,
    })
  })
})

describe('computeLowBalanceAlerts', () => {
  it('filters disabled, archived, and healthy accounts and sorts most depleted first', () => {
    const accounts = [
      makeAccount({
        id: 'cash',
        name: 'Cash',
        type: 'cash',
        balance: 25_000n,
        lowBalanceThresholdBase: 50_000n, // 0.5
      }),
      makeAccount({
        id: 'bkash',
        name: 'bKash',
        type: 'mobile_wallet',
        balance: 250_000n,
        lowBalanceThresholdBase: 200_000n, // above threshold
      }),
      makeAccount({
        id: 'rapid',
        name: 'Rapid Pass',
        type: 'transit_card',
        balance: 2_000n,
        lowBalanceThresholdBase: 20_000n, // 0.1
      }),
      makeAccount({
        id: 'nagad',
        name: 'Nagad',
        type: 'mobile_wallet',
        balance: 0n,
        lowBalanceThresholdBase: 0n, // disabled
      }),
      makeAccount({
        id: 'old-cash',
        name: 'Old Cash',
        type: 'cash',
        balance: 0n,
        lowBalanceThresholdBase: 50_000n,
        archived: true,
      }),
    ]
    const alerts = computeLowBalanceAlerts({
      accounts,
      transferPairs: [makePair('bkash', 'rapid', 2), makePair('bkash', 'cash', 1)],
      nowMs: NOW,
    })
    expect(alerts.map((a) => a.accountId)).toEqual(['rapid', 'cash'])
    expect(alerts[0]?.suggestion?.actionLabel).toBe('Recharge from bKash')
    expect(alerts[1]?.suggestion?.actionLabel).toBe('Cash out from bKash')
  })
})
