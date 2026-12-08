import { describe, expect, it } from 'vitest'

import {
  compareOtherLast,
  isOtherLabel,
  resolveCategoryAccount,
  type CategoryAccountCandidate,
  type CategoryRecentAccountEntry,
} from './categories'

const makeCategories = (rows: CategoryAccountCandidate[]) => new Map(rows.map((r) => [r.id, r]))

describe('resolveCategoryAccount', () => {
  const eligible = new Set(['bkash', 'cash', 'city-bank'])

  it('prefers direct category mapping over parent mapping and history', () => {
    const categories = makeCategories([
      { id: 'food', parentId: null, defaultAccountId: 'cash' },
      { id: 'coffee', parentId: 'food', defaultAccountId: 'bkash' },
    ])
    const recent = new Map<string, CategoryRecentAccountEntry>([
      ['coffee', { accountId: 'city-bank', usedAt: '2026-12-08T01:00:00Z' }],
    ])
    expect(
      resolveCategoryAccount({
        categoryId: 'coffee',
        categories,
        eligibleAccountIds: eligible,
        recentByCategory: recent,
      }),
    ).toEqual({ accountId: 'bkash', source: 'mapping' })
  })

  it('falls back to parent mapping when child has no direct mapping', () => {
    const categories = makeCategories([
      { id: 'food', parentId: null, defaultAccountId: 'cash' },
      { id: 'coffee', parentId: 'food', defaultAccountId: null },
    ])
    const recent = new Map<string, CategoryRecentAccountEntry>([
      ['coffee', { accountId: 'city-bank', usedAt: '2026-12-08T01:00:00Z' }],
    ])
    expect(
      resolveCategoryAccount({
        categoryId: 'coffee',
        categories,
        eligibleAccountIds: eligible,
        recentByCategory: recent,
      }),
    ).toEqual({ accountId: 'cash', source: 'parent_mapping' })
  })

  it('uses exact category history over sibling/parent history', () => {
    const categories = makeCategories([
      { id: 'food', parentId: null, defaultAccountId: null },
      { id: 'coffee', parentId: 'food', defaultAccountId: null },
      { id: 'groceries', parentId: 'food', defaultAccountId: null },
    ])
    const recent = new Map<string, CategoryRecentAccountEntry>([
      ['coffee', { accountId: 'bkash', usedAt: '2026-12-01T01:00:00Z' }],
      ['groceries', { accountId: 'city-bank', usedAt: '2026-12-08T01:00:00Z' }],
    ])
    expect(
      resolveCategoryAccount({
        categoryId: 'coffee',
        categories,
        eligibleAccountIds: eligible,
        recentByCategory: recent,
      }),
    ).toEqual({ accountId: 'bkash', source: 'history' })
  })

  it('uses most recently used sibling/parent/child history when exact category has none', () => {
    const categories = makeCategories([
      { id: 'food', parentId: null, defaultAccountId: null },
      { id: 'coffee', parentId: 'food', defaultAccountId: null },
      { id: 'groceries', parentId: 'food', defaultAccountId: null },
      { id: 'dining', parentId: 'food', defaultAccountId: null },
    ])
    const recent = new Map<string, CategoryRecentAccountEntry>([
      ['groceries', { accountId: 'cash', usedAt: '2026-12-05T01:00:00Z' }],
      ['dining', { accountId: 'bkash', usedAt: '2026-12-07T01:00:00Z' }],
    ])
    expect(
      resolveCategoryAccount({
        categoryId: 'coffee',
        categories,
        eligibleAccountIds: eligible,
        recentByCategory: recent,
      }),
    ).toEqual({ accountId: 'bkash', source: 'similar_history' })

    expect(
      resolveCategoryAccount({
        categoryId: 'food',
        categories,
        eligibleAccountIds: eligible,
        recentByCategory: recent,
      }),
    ).toEqual({ accountId: 'bkash', source: 'similar_history' })
  })

  it('skips ineligible (archived or non-liquid) mapped or recent accounts', () => {
    const categories = makeCategories([
      { id: 'food', parentId: null, defaultAccountId: 'archived-acct' },
      { id: 'coffee', parentId: 'food', defaultAccountId: 'non-liquid-acct' },
      { id: 'groceries', parentId: 'food', defaultAccountId: null },
    ])
    const recent = new Map<string, CategoryRecentAccountEntry>([
      ['coffee', { accountId: 'non-liquid-acct', usedAt: '2026-12-08T01:00:00Z' }],
      ['groceries', { accountId: 'city-bank', usedAt: '2026-12-06T01:00:00Z' }],
    ])
    expect(
      resolveCategoryAccount({
        categoryId: 'coffee',
        categories,
        eligibleAccountIds: eligible,
        recentByCategory: recent,
      }),
    ).toEqual({ accountId: 'city-bank', source: 'similar_history' })
  })
})

describe('isOtherLabel and compareOtherLast', () => {
  it('detects Other, Others, Other accounts, and fallback system keys', () => {
    expect(isOtherLabel('Other')).toBe(true)
    expect(isOtherLabel('  others ')).toBe(true)
    expect(isOtherLabel('Other accounts')).toBe(true)
    expect(isOtherLabel('Custom', 'other')).toBe(true)
    expect(isOtherLabel('Custom', 'income_other')).toBe(true)
    expect(isOtherLabel('Pets')).toBe(false)
    expect(isOtherLabel('Other pets')).toBe(false)
  })

  it('sorts Other(s) to the end while keeping relative order of others', () => {
    const items = [
      { name: 'Other', systemKey: 'other' },
      { name: 'Shopping', systemKey: null },
      { name: 'Others', systemKey: null },
      { name: 'Pets', systemKey: null },
    ]
    const sorted = [...items].sort((a, b) => compareOtherLast(a, b))
    expect(sorted.map((i) => i.name)).toEqual(['Shopping', 'Pets', 'Other', 'Others'])
  })
})
