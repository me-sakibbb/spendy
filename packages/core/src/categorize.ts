import type { EntryKind } from './transactions'

/**
 * Auto category (F15, on-device part): picks a category for a note from the user's learned
 * rules, then category names, then built-in keywords, else the kind's "Other" category.
 * Cloud AI joins as a fallback with F11 (Phase 4).
 */

export type CategoryCandidate = {
  id: string
  parentId: string | null
  kind: EntryKind
  name: string
  systemKey: string | null
  archived: boolean
}

/** A learned keyword -> category mapping (category_rules). */
export type CategoryRule = { pattern: string; categoryId: string; hits: number }

export type CategorySuggestion = {
  categoryId: string
  /** `fallback` means nothing matched and the kind's "Other" was used. */
  source: 'rule' | 'name' | 'keyword' | 'fallback'
}

const STOPWORDS = new Set([
  'a',
  'an',
  'and',
  'at',
  'bdt',
  'bought',
  'buy',
  'by',
  'for',
  'from',
  'got',
  'in',
  'is',
  'me',
  'my',
  'of',
  'on',
  'or',
  'paid',
  'pay',
  'the',
  'tk',
  'taka',
  'to',
  'usd',
  'via',
  'with',
])

const MAX_KEYWORDS = 10

/** Lowercased words of a note worth matching and learning: no stopwords or bare numbers. */
export function noteKeywords(note: string): string[] {
  const seen = new Set<string>()
  // \p{M} keeps combining marks (e.g. Bangla vowel signs) inside their word.
  for (const word of note.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u)) {
    if (word.length < 2 || word.length > 40 || STOPWORDS.has(word) || /^\d+$/.test(word)) continue
    seen.add(word)
    if (seen.size === MAX_KEYWORDS) break
  }
  return [...seen]
}

/**
 * Built-in keywords by default category name (F13, lowercased). A category the user renames
 * stops matching these but still learns from their own picks.
 */
const BUILTIN_KEYWORDS: Record<string, readonly string[]> = {
  groceries: [
    'grocery',
    'groceries',
    'bazar',
    'bazaar',
    'vegetables',
    'rice',
    'fish',
    'meat',
    'chicken',
    'eggs',
    'milk',
    'shwapno',
    'agora',
    'meenabazar',
  ],
  restaurants: [
    'lunch',
    'dinner',
    'breakfast',
    'restaurant',
    'cafe',
    'coffee',
    'biryani',
    'kacchi',
    'pizza',
    'burger',
  ],
  'street food/snacks': [
    'snack',
    'snacks',
    'tea',
    'cha',
    'fuchka',
    'singara',
    'samosa',
    'jhalmuri',
    'chotpoti',
  ],
  delivery: ['foodpanda', 'delivery'],
  'rickshaw/cng': ['rickshaw', 'cng'],
  'ride-sharing': ['uber', 'pathao', 'obhai', 'ride'],
  fuel: ['fuel', 'petrol', 'octane', 'diesel'],
  'bus/metro': ['bus', 'metro', 'train'],
  electricity: ['electricity', 'desco', 'dpdc', 'nesco'],
  gas: ['titas', 'cylinder', 'lpg'],
  water: ['wasa', 'water'],
  internet: ['internet', 'wifi', 'broadband'],
  'mobile recharge': [
    'recharge',
    'flexiload',
    'topup',
    'gp',
    'robi',
    'banglalink',
    'teletalk',
    'airtel',
  ],
  rent: ['rent', 'landlord'],
  maintenance: ['repair', 'plumber', 'electrician', 'maintenance'],
  health: ['medicine', 'pharmacy', 'doctor', 'hospital', 'clinic', 'dental'],
  education: ['tuition', 'school', 'college', 'university', 'course', 'book', 'books', 'exam'],
  clothes: ['clothes', 'shirt', 'pant', 'pants', 'saree', 'shoes', 'panjabi', 'tshirt'],
  electronics: ['phone', 'laptop', 'charger', 'headphone', 'earphone', 'electronics'],
  household: ['household', 'detergent', 'soap', 'furniture'],
  entertainment: ['movie', 'cinema', 'game', 'concert'],
  'personal care': ['salon', 'haircut', 'barber', 'cosmetics', 'parlour', 'parlor'],
  subscriptions: ['netflix', 'spotify', 'youtube', 'subscription', 'icloud', 'chatgpt'],
  'family & gifts': ['gift', 'birthday', 'wedding', 'family'],
  'donations/zakat': ['zakat', 'donation', 'charity', 'sadaqah', 'mosque'],
  travel: ['hotel', 'flight', 'travel', 'trip', 'tour', 'resort'],
  'fees & charges': ['fee', 'fees', 'charge', 'charges', 'cashout', 'vat'],
  salary: ['salary', 'payroll', 'wage', 'wages'],
  'business/freelance': ['freelance', 'client', 'upwork', 'fiverr', 'invoice', 'business'],
  'gifts received': ['gift', 'eid', 'salami'],
  'investment returns': ['dividend', 'interest', 'profit', 'fdr', 'dps'],
  refunds: ['refund', 'cashback', 'reversal'],
}

const FALLBACK_KEYS: Record<EntryKind, string> = { expense: 'other', income: 'income_other' }

// Weights: a learned pick beats a name match, which beats a built-in keyword.
const RULE_SCORE = 3
const RULE_HIT_BONUS = 0.4
const MAX_COUNTED_HITS = 5
const NAME_SCORE = 2
const KEYWORD_SCORE = 1.5
/** Breaks ties toward the more specific subcategory. */
const SUBCATEGORY_BONUS = 0.1
/** The strongest kind of evidence for a category names its source. */
const SOURCE_RANK: Record<CategorySuggestion['source'], number> = {
  rule: 3,
  name: 2,
  keyword: 1,
  fallback: 0,
}

export function suggestCategory({
  note,
  kind,
  categories,
  rules,
}: {
  note: string
  kind: EntryKind
  categories: readonly CategoryCandidate[]
  rules: readonly CategoryRule[]
}): CategorySuggestion | null {
  const live = categories.filter((c) => c.kind === kind && !c.archived)
  const words = new Set(noteKeywords(note))
  const scores = new Map<string, { score: number; source: CategorySuggestion['source'] }>()

  function add(category: CategoryCandidate, score: number, source: CategorySuggestion['source']) {
    const current = scores.get(category.id)
    const bonus = current ? 0 : category.parentId ? SUBCATEGORY_BONUS : 0
    scores.set(category.id, {
      score: (current?.score ?? 0) + score + bonus,
      source:
        current && SOURCE_RANK[current.source] > SOURCE_RANK[source] ? current.source : source,
    })
  }

  if (words.size > 0) {
    const byId = new Map(live.map((c) => [c.id, c]))
    for (const rule of rules) {
      const category = byId.get(rule.categoryId)
      if (category && words.has(rule.pattern)) {
        add(category, RULE_SCORE + Math.min(rule.hits, MAX_COUNTED_HITS) * RULE_HIT_BONUS, 'rule')
      }
    }
    for (const category of live) {
      if (noteKeywords(category.name).some((w) => words.has(w))) add(category, NAME_SCORE, 'name')
      const keywords = BUILTIN_KEYWORDS[category.name.toLowerCase()] ?? []
      if (keywords.some((k) => words.has(k))) add(category, KEYWORD_SCORE, 'keyword')
    }
  }

  let best: { id: string; score: number; source: CategorySuggestion['source'] } | null = null
  for (const [id, entry] of scores) {
    if (!best || entry.score > best.score) best = { id, ...entry }
  }
  if (best) return { categoryId: best.id, source: best.source }

  const fallback = live.find((c) => c.systemKey === FALLBACK_KEYS[kind])
  return fallback ? { categoryId: fallback.id, source: 'fallback' } : null
}
