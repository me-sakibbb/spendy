import { describe, expect, it } from 'vitest'

import { defaultAccountIsLiquid } from './accounts'
import {
  categorizePrompt,
  categorizeRequestSchema,
  classifyAccountPrompt,
  fallbackCategory,
  normalizeCategorizeNote,
  noteKeywords,
  parseCategorizeOutput,
  parseClassifyAccountOutput,
  type CategoryCandidate,
} from './categorize'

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

describe('normalizeCategorizeNote', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeCategorizeNote('  Lunch   at\tSultan  ')).toBe('Lunch at Sultan')
  })
})

describe('noteKeywords', () => {
  it('keeps meaningful lowercased words', () => {
    expect(noteKeywords('Lunch at Sultan’s Dine, 250 tk!')).toEqual(['lunch', 'sultan', 'dine'])
  })

  it('keeps Bangla words', () => {
    expect(noteKeywords('বাজার খরচ')).toEqual(['বাজার', 'খরচ'])
  })
})

describe('fallbackCategory', () => {
  it('returns the live Other system category for each kind', () => {
    expect(fallbackCategory(categories, 'expense')?.id).toBe('other')
    expect(fallbackCategory(categories, 'income')?.id).toBe('income-other')
  })

  it('returns null when missing', () => {
    expect(fallbackCategory([], 'expense')).toBeNull()
  })
})

describe('categorizeRequestSchema', () => {
  it('accepts a valid expense or income note', () => {
    expect(categorizeRequestSchema.parse({ note: '  Uber to office ', kind: 'expense' })).toEqual({
      note: 'Uber to office',
      kind: 'expense',
    })
  })

  it('rejects empty notes and invalid kinds', () => {
    expect(categorizeRequestSchema.safeParse({ note: '   ', kind: 'expense' }).success).toBe(false)
    expect(categorizeRequestSchema.safeParse({ note: 'Lunch', kind: 'transfer' }).success).toBe(
      false,
    )
  })
})

describe('categorizePrompt', () => {
  it('lists only live categories of the requested kind with parent > child labels', () => {
    const prompt = categorizePrompt({ note: 'Kacchi', kind: 'expense', categories })
    expect(prompt).not.toBeNull()
    const payload = JSON.parse(prompt!.user) as {
      type: string
      note: string
      categories: { id: number; name: string; isSubcategory?: boolean }[]
      pastUserPreferences?: unknown
    }
    expect(payload.type).toBe('expense')
    expect(payload.note).toBe('Kacchi')
    expect(payload.categories.map((c) => c.name)).toEqual([
      'Food & Dining',
      'Food & Dining > Restaurants',
      'Food & Dining > Groceries',
      'Transport',
      'Transport > Ride-sharing',
      'Other',
    ])
    expect(payload.categories[1]?.isSubcategory).toBe(true)
    expect(payload.categories[0]?.isSubcategory).toBeUndefined()
    expect(payload.pastUserPreferences).toBeUndefined()
    expect(prompt!.indexToId.get(2)).toBe('restaurants')
    expect(prompt!.indexToId.get(6)).toBe('other')
  })

  it('includes matching live user hints sorted by hits and ignores archived or other-kind rules', () => {
    const prompt = categorizePrompt({
      note: 'Sultan lunch',
      kind: 'expense',
      categories,
      rules: [
        { pattern: 'lunch', categoryId: 'restaurants', hits: 1 },
        { pattern: 'sultan', categoryId: 'groceries', hits: 4 },
        { pattern: 'bonus', categoryId: 'salary', hits: 9 },
        { pattern: 'mall', categoryId: 'old', hits: 9 },
      ],
    })
    const payload = JSON.parse(prompt!.user) as {
      pastUserPreferences: { keyword: string; category: string; times: number }[]
    }
    expect(payload.pastUserPreferences).toEqual([
      { keyword: 'sultan', category: 'Food & Dining > Groceries', times: 4 },
      { keyword: 'lunch', category: 'Food & Dining > Restaurants', times: 1 },
    ])
  })

  it('returns null when there are no live categories for the kind', () => {
    expect(categorizePrompt({ note: 'Test', kind: 'expense', categories: [] })).toBeNull()
  })
})

describe('parseCategorizeOutput', () => {
  const indexToId = new Map<number, string>([
    [1, 'food'],
    [2, 'restaurants'],
    [6, 'other'],
  ])

  it('parses clean JSON responses', () => {
    expect(parseCategorizeOutput('{"id": 2}', indexToId)).toBe('restaurants')
    expect(parseCategorizeOutput('{"id": "6"}', indexToId)).toBe('other')
  })

  it('handles markdown fences and bare integers', () => {
    expect(parseCategorizeOutput('```json\n{"id": 1}\n```', indexToId)).toBe('food')
    expect(parseCategorizeOutput('2', indexToId)).toBe('restaurants')
  })

  it('rejects unknown indices and garbage', () => {
    expect(parseCategorizeOutput('{"id": 99}', indexToId)).toBeNull()
    expect(parseCategorizeOutput('{"id": 1.5}', indexToId)).toBeNull()
    expect(parseCategorizeOutput('Restaurants', indexToId)).toBeNull()
    expect(parseCategorizeOutput('', indexToId)).toBeNull()
  })
})

describe('account liquidity classification', () => {
  it('defaults portfolio accounts to non-liquid and others to liquid', () => {
    expect(defaultAccountIsLiquid('cash')).toBe(true)
    expect(defaultAccountIsLiquid('mobile_wallet')).toBe(true)
    expect(defaultAccountIsLiquid('bank')).toBe(true)
    expect(defaultAccountIsLiquid('virtual_card')).toBe(true)
    expect(defaultAccountIsLiquid('transit_card')).toBe(true)
    expect(defaultAccountIsLiquid('custom')).toBe(true)
    expect(defaultAccountIsLiquid('crypto_exchange')).toBe(false)
    expect(defaultAccountIsLiquid('stock_broker')).toBe(false)
  })

  it('builds a clean JSON prompt for classify-account', () => {
    const prompt = classifyAccountPrompt({
      name: '  BRAC   FDR  ',
      type: 'bank',
      asset: 'BDT',
    })
    expect(prompt.system).toContain('isLiquid')
    expect(JSON.parse(prompt.user)).toEqual({
      name: 'BRAC FDR',
      type: 'bank',
      asset: 'BDT',
    })
  })

  it('parses valid JSON, fenced JSON, and regex fallback', () => {
    expect(parseClassifyAccountOutput('{"isLiquid": false}')).toBe(false)
    expect(parseClassifyAccountOutput('```json\n{"isLiquid": true}\n```')).toBe(true)
    expect(parseClassifyAccountOutput('Sure: {"isLiquid": false}')).toBe(false)
    expect(parseClassifyAccountOutput('{"isLiquid": "true"}')).toBeNull()
    expect(parseClassifyAccountOutput('')).toBeNull()
  })
})
