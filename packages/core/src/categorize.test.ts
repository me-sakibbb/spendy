import { describe, expect, it } from 'vitest'

import { noteKeywords, suggestCategory, type CategoryCandidate } from './categorize'

const category = (
  id: string,
  name: string,
  kind: CategoryCandidate['kind'] = 'expense',
  extra: Partial<CategoryCandidate> = {},
): CategoryCandidate => ({
  id,
  parentId: null,
  kind,
  name,
  systemKey: null,
  archived: false,
  ...extra,
})

const categories = [
  category('food', 'Food & Dining'),
  category('restaurants', 'Restaurants', 'expense', { parentId: 'food' }),
  category('groceries', 'Groceries', 'expense', { parentId: 'food' }),
  category('transport', 'Transport'),
  category('ride', 'Ride-sharing', 'expense', { parentId: 'transport' }),
  category('other', 'Other', 'expense', { systemKey: 'other' }),
  category('salary', 'Salary', 'income'),
  category('income-other', 'Other', 'income', { systemKey: 'income_other' }),
  category('old', 'Shopping', 'expense', { archived: true }),
]

const suggest = (note: string, kind: CategoryCandidate['kind'] = 'expense', rules = []) =>
  suggestCategory({ note, kind, categories, rules })

describe('noteKeywords', () => {
  it('keeps meaningful lowercased words', () => {
    expect(noteKeywords('Lunch at Sultan’s Dine, 250 tk!')).toEqual(['lunch', 'sultan', 'dine'])
  })

  it('keeps Bangla words', () => {
    expect(noteKeywords('বাজার খরচ')).toEqual(['বাজার', 'খরচ'])
  })
})

describe('suggestCategory', () => {
  it('uses built-in keywords', () => {
    expect(suggest('Lunch with team')).toEqual({ categoryId: 'restaurants', source: 'keyword' })
    expect(suggest('Uber to office')).toEqual({ categoryId: 'ride', source: 'keyword' })
    expect(suggest('October salary', 'income')).toEqual({ categoryId: 'salary', source: 'name' })
  })

  it('matches category names', () => {
    expect(suggest('groceries for the week')?.categoryId).toBe('groceries')
  })

  it('prefers what the user taught it', () => {
    const rules = [{ pattern: 'sultan', categoryId: 'groceries', hits: 2 }]
    expect(suggestCategory({ note: 'Sultan lunch', kind: 'expense', categories, rules })).toEqual({
      categoryId: 'groceries',
      source: 'rule',
    })
  })

  it('ignores rules pointing at the other kind or archived categories', () => {
    const rules = [
      { pattern: 'bonus', categoryId: 'salary', hits: 5 },
      { pattern: 'mall', categoryId: 'old', hits: 5 },
    ]
    expect(suggestCategory({ note: 'bonus mall', kind: 'expense', categories, rules })).toEqual({
      categoryId: 'other',
      source: 'fallback',
    })
  })

  it('falls back to the kind’s Other', () => {
    expect(suggest('something random')).toEqual({ categoryId: 'other', source: 'fallback' })
    expect(suggest('', 'income')).toEqual({ categoryId: 'income-other', source: 'fallback' })
  })
})
