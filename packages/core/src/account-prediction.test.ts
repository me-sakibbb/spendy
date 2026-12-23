import { describe, expect, it } from 'vitest'

import {
  noteTitleSimilarity,
  predictAccountFromNote,
  type NoteAccountHistoryEntry,
} from './account-prediction'

const NOW = Date.parse('2026-12-24T00:00:00Z')
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString()

function entry(
  note: string,
  accountId: string,
  days: number,
  options?: { kind?: 'expense' | 'income'; asset?: string },
): NoteAccountHistoryEntry {
  return {
    note,
    accountId,
    asset: options?.asset ?? 'BDT',
    kind: options?.kind ?? 'expense',
    occurredAt: daysAgo(days),
  }
}

describe('noteTitleSimilarity', () => {
  it('returns 0 for empty/1-char notes and 1 for exact normalized matches', () => {
    expect(noteTitleSimilarity('', 'Uber')).toBe(0)
    expect(noteTitleSimilarity('a', 'Apple')).toBe(0)
    expect(noteTitleSimilarity('  Uber   Ride ', 'uber ride')).toBe(1)
  })

  it('matches prefixes, typos, compound words, and Bangla titles', () => {
    expect(noteTitleSimilarity('Uber', 'Uber to office')).toBeGreaterThanOrEqual(0.7)
    expect(noteTitleSimilarity('Sultan', "Lunch at Sultan's Dine")).toBeGreaterThanOrEqual(0.6)
    expect(noteTitleSimilarity('Rikshaw', 'Rickshaw')).toBeGreaterThanOrEqual(0.55)
    expect(noteTitleSimilarity('PathaoFood', 'Pathao food')).toBeGreaterThanOrEqual(0.65)
    expect(noteTitleSimilarity('বাস', 'বাস ভাড়া')).toBeGreaterThanOrEqual(0.7)
  })

  it('does not falsely match on stopwords alone', () => {
    expect(noteTitleSimilarity('Paid to Karim', 'Paid to Rahim')).toBeLessThan(0.35)
  })
})

describe('predictAccountFromNote', () => {
  const eligible = new Set(['bkash', 'cash', 'city-bank', 'redotpay'])

  it('returns null for short notes, empty history, or unrelated titles', () => {
    const history = [entry('Uber to office', 'bkash', 1)]
    expect(
      predictAccountFromNote({
        note: 'U',
        kind: 'expense',
        history,
        eligibleAccountIds: eligible,
        nowMs: NOW,
      }),
    ).toBeNull()
    expect(
      predictAccountFromNote({
        note: 'Rent',
        kind: 'expense',
        history,
        eligibleAccountIds: eligible,
        nowMs: NOW,
      }),
    ).toBeNull()
    expect(
      predictAccountFromNote({
        note: 'Uber',
        kind: 'expense',
        history: [],
        eligibleAccountIds: eligible,
        nowMs: NOW,
      }),
    ).toBeNull()
  })

  it('separates expense and income history and skips ineligible accounts', () => {
    const history = [
      entry('Monthly payment', 'city-bank', 1, { kind: 'income' }),
      entry('Monthly payment', 'archived-acct', 1, { kind: 'expense' }),
      entry('Monthly payment', 'bkash', 5, { kind: 'expense' }),
    ]
    expect(
      predictAccountFromNote({
        note: 'Monthly payment',
        kind: 'expense',
        history,
        eligibleAccountIds: eligible,
        nowMs: NOW,
      }),
    )?.toMatchObject({ accountId: 'bkash', matchCount: 1 })
    expect(
      predictAccountFromNote({
        note: 'Monthly payment',
        kind: 'income',
        history,
        eligibleAccountIds: eligible,
        nowMs: NOW,
      }),
    )?.toMatchObject({ accountId: 'city-bank', matchCount: 1 })
  })

  it('resists a single recent outlier against frequent recent usage', () => {
    const history = [
      entry('Coffee', 'cash', 1),
      entry('Coffee', 'bkash', 2),
      entry('Coffee', 'bkash', 4),
      entry('Coffee', 'bkash', 6),
      entry('Coffee', 'bkash', 8),
      entry('Coffee', 'bkash', 10),
    ]
    expect(
      predictAccountFromNote({
        note: 'Coffee',
        kind: 'expense',
        history,
        eligibleAccountIds: eligible,
        nowMs: NOW,
      }),
    )?.toMatchObject({ accountId: 'bkash', matchCount: 5 })
  })

  it('adapts when the user switches accounts for recent entries over stale history', () => {
    const history = [
      entry('Internet bill', 'city-bank', 2),
      entry('Internet bill', 'city-bank', 30),
      entry('Internet bill', 'bkash', 180),
      entry('Internet bill', 'bkash', 210),
      entry('Internet bill', 'bkash', 240),
    ]
    expect(
      predictAccountFromNote({
        note: 'Internet bill',
        kind: 'expense',
        history,
        eligibleAccountIds: eligible,
        nowMs: NOW,
      }),
    )?.toMatchObject({ accountId: 'city-bank' })
  })

  it('breaks equal frequency ties by recency', () => {
    const history = [entry('Groceries', 'city-bank', 2), entry('Groceries', 'bkash', 20)]
    expect(
      predictAccountFromNote({
        note: 'Groceries',
        kind: 'expense',
        history,
        eligibleAccountIds: eligible,
        nowMs: NOW,
      }),
    )?.toMatchObject({ accountId: 'city-bank' })
  })

  it('lets strong exact matches beat many weaker partial matches', () => {
    const history = [
      entry("Lunch at Sultan's Dine", 'city-bank', 10),
      entry("Lunch at Sultan's Dine", 'city-bank', 20),
      ...Array.from({ length: 15 }, (_, i) => entry('Lunch at Office', 'cash', i + 1)),
    ]
    expect(
      predictAccountFromNote({
        note: "Lunch at Sultan's Dine",
        kind: 'expense',
        history,
        eligibleAccountIds: eligible,
        nowMs: NOW,
      }),
    )?.toMatchObject({ accountId: 'city-bank', matchCount: 2 })
  })

  it('preserves (accountId, asset) for multi-asset accounts', () => {
    const history = [
      entry('Netflix', 'redotpay', 2, { asset: 'USD' }),
      entry('Netflix', 'redotpay', 32, { asset: 'USD' }),
      entry('Netflix', 'bkash', 60, { asset: 'BDT' }),
    ]
    expect(
      predictAccountFromNote({
        note: 'Netflix',
        kind: 'expense',
        history,
        eligibleAccountIds: eligible,
        nowMs: NOW,
      }),
    )?.toMatchObject({ accountId: 'redotpay', asset: 'USD', matchCount: 2 })
  })
})
