import { z } from 'zod'

import { ACCOUNT_TYPES, type AccountType } from './accounts'
import { ENTRY_KINDS, MAX_NOTE_LENGTH, type EntryKind } from './transactions'

/**
 * Auto category (F15, system-design 9): cloud AI picks the best category for a note using the
 * user's live categories and matching learned correction hints (`category_rules`), falling back
 * to the kind's "Other" category when AI is off or unavailable.
 */

export type CategoryCandidate = {
  id: string
  parentId: string | null
  kind: EntryKind
  name: string
  systemKey: string | null
  archived: boolean
}

/** A learned keyword -> category mapping (category_rules), passed to AI as a hint. */
export type CategoryRule = { pattern: string; categoryId: string; hits: number }

/** Minimum normalized note length before calling AI categorization. */
export const MIN_CATEGORIZE_NOTE_LENGTH = 2

/** Request payload for `POST /api/ai/categorize`. */
export const categorizeRequestSchema = z.object({
  note: z.string().trim().min(1).max(MAX_NOTE_LENGTH),
  kind: z.enum(ENTRY_KINDS),
})
export type CategorizeRequest = z.infer<typeof categorizeRequestSchema>

/** What `POST /api/ai/categorize` answers (F15). Anything but `ok` falls back to Other. */
export type CategorizeResponse =
  | { status: 'ok'; categoryId: string }
  /** Cloud AI is off in Settings (T7). */
  | { status: 'disabled' }
  /** Daily AI limit reached (T3). */
  | { status: 'limited' }
  /** Not configured, or the AI call failed. */
  | { status: 'unavailable' }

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
const MAX_HINTS = 10

const FALLBACK_KEYS: Record<EntryKind, string> = { expense: 'other', income: 'income_other' }

/** Trims and collapses whitespace so equivalent notes share one cache key. */
export function normalizeCategorizeNote(note: string): string {
  return note.trim().replace(/\s+/g, ' ')
}

/** Lowercased words of a note worth saving/looking up as learned correction hints. */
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

/** The kind's live "Other" system category, used when AI is off, empty or unavailable. */
export function fallbackCategory(
  categories: readonly CategoryCandidate[],
  kind: EntryKind,
): CategoryCandidate | null {
  return (
    categories.find((c) => c.kind === kind && !c.archived && c.systemKey === FALLBACK_KEYS[kind]) ??
    null
  )
}

export type CategorizePrompt = {
  system: string
  user: string
  /** Maps the short 1-based numeric index shown to the model back to the real category UUID. */
  indexToId: Map<number, string>
}

function categoryLabel(
  category: CategoryCandidate,
  byId: ReadonlyMap<string, CategoryCandidate>,
): string {
  const parent = category.parentId ? byId.get(category.parentId) : undefined
  return parent ? `${parent.name} > ${category.name}` : category.name
}

/**
 * Builds the system and user prompt for Gemini auto-categorization (F15, system-design 9).
 * Uses short integer indices instead of UUIDs so the model never hallucinates an ID.
 */
export function categorizePrompt({
  note,
  kind,
  categories,
  rules = [],
}: {
  note: string
  kind: EntryKind
  categories: readonly CategoryCandidate[]
  rules?: readonly CategoryRule[]
}): CategorizePrompt | null {
  const live = categories.filter((c) => c.kind === kind && !c.archived)
  if (live.length === 0) return null

  const byId = new Map(live.map((c) => [c.id, c]))
  const indexToId = new Map<number, string>()

  // Group parents with their subcategories so the hierarchy is clear to the model.
  const ordered: CategoryCandidate[] = []
  const placed = new Set<string>()
  for (const c of live) {
    if (c.parentId && byId.has(c.parentId)) continue
    ordered.push(c)
    placed.add(c.id)
    for (const child of live) {
      if (child.parentId === c.id) {
        ordered.push(child)
        placed.add(child.id)
      }
    }
  }
  for (const c of live) {
    if (!placed.has(c.id)) ordered.push(c)
  }

  const categoryEntries = ordered.map((c, i) => {
    const idx = i + 1
    indexToId.set(idx, c.id)
    const isSubcategory = Boolean(c.parentId && byId.has(c.parentId))
    return {
      id: idx,
      name: categoryLabel(c, byId),
      ...(isSubcategory ? { isSubcategory: true } : {}),
    }
  })

  const hints = [...rules]
    .filter((r) => byId.has(r.categoryId))
    .sort((a, b) => b.hits - a.hits)
    .slice(0, MAX_HINTS)
    .map((r) => ({
      keyword: r.pattern,
      category: categoryLabel(byId.get(r.categoryId)!, byId),
      times: r.hits,
    }))

  const system = [
    'You are Spendy, a personal finance app used in Bangladesh.',
    'Transaction notes may be in English, Banglish (Romanized Bangla, e.g. bazar, kacchi, cha, rickshaw, flexiload, salami), or Bangla script.',
    'Pick the single best category id from the provided categories list for the given note and transaction type.',
    'Prefer a specific subcategory (marked isSubcategory: true, shown as "Parent > Subcategory") whenever it clearly fits; use a parent category when the note fits the broad group but none of its subcategories specifically; use "Other" only when nothing else fits.',
    'If pastUserPreferences are provided, treat them as helpful hints from the user’s past manual picks (especially for personal shop names or nicknames), but prioritize the full meaning of the note if a hint conflicts with it.',
    'Reply with ONLY valid JSON of the form {"id": <number>}.',
  ].join(' ')

  const payload = {
    type: kind,
    note: normalizeCategorizeNote(note),
    categories: categoryEntries,
    ...(hints.length > 0 ? { pastUserPreferences: hints } : {}),
  }

  return { system, user: JSON.stringify(payload), indexToId }
}

/**
 * Extracts and validates the chosen category UUID from Gemini's JSON response.
 * Returns null if the output can't be parsed or doesn't match a live category index.
 */
export function parseCategorizeOutput(
  text: string,
  indexToId: ReadonlyMap<number, string>,
): string | null {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
  if (!trimmed) return null

  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (typeof parsed === 'number' && Number.isInteger(parsed)) {
      return indexToId.get(parsed) ?? null
    }
    if (parsed && typeof parsed === 'object' && 'id' in parsed) {
      const raw = (parsed as { id: unknown }).id
      const num = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN
      if (Number.isInteger(num)) return indexToId.get(num) ?? null
    }
  } catch {
    const match = trimmed.match(/"id"\s*:\s*(\d+)/) ?? trimmed.match(/^\s*(\d+)\s*$/)
    if (match?.[1]) {
      return indexToId.get(Number(match[1])) ?? null
    }
  }
  return null
}

/** Request payload for `POST /api/ai/classify-account`. */
export const classifyAccountRequestSchema = z.object({
  name: z.string().trim().min(1).max(60),
  type: z.enum(ACCOUNT_TYPES),
  asset: z.string().trim().min(1).max(16).optional(),
})
export type ClassifyAccountRequest = z.infer<typeof classifyAccountRequestSchema>

/** What `POST /api/ai/classify-account` answers. Anything but `ok` falls back to defaultAccountIsLiquid. */
export type ClassifyAccountResponse =
  | { status: 'ok'; isLiquid: boolean }
  | { status: 'disabled' }
  | { status: 'limited' }
  | { status: 'unavailable' }

/** Builds the system and user prompt for AI account liquidity classification. */
export function classifyAccountPrompt({
  name,
  type,
  asset,
}: ClassifyAccountRequest): { system: string; user: string } {
  const system = [
    'You are Spendy, a personal finance app used in Bangladesh.',
    'Classify whether the given account or asset is liquid (isLiquid: true) or non-liquid (isLiquid: false).',
    'Liquid means immediately spendable everyday money: cash, mobile wallets (bKash, Nagad, Rocket, Upay), regular checking or savings bank accounts, debit/virtual cards (RedotPay, Payoneer), and transit cards (Rapid Pass, MRT Pass).',
    'Non-liquid means investments or locked/illiquid assets: stocks (DSE, IBKR), crypto exchanges/holdings (Binance), FDR/fixed deposits, DPS, Sanchaypatra, gold, real estate/land, provident funds, and locked savings.',
    'Reply with ONLY valid JSON of the form {"isLiquid": true} or {"isLiquid": false}.',
  ].join(' ')

  const payload: { name: string; type: AccountType; asset?: string } = {
    name: normalizeCategorizeNote(name),
    type,
    ...(asset ? { asset } : {}),
  }

  return { system, user: JSON.stringify(payload) }
}

/** Extracts the boolean `isLiquid` from the AI JSON response, or null if invalid. */
export function parseClassifyAccountOutput(text: string): boolean | null {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
  if (!trimmed) return null

  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (parsed && typeof parsed === 'object' && 'isLiquid' in parsed) {
      const raw = (parsed as { isLiquid: unknown }).isLiquid
      if (typeof raw === 'boolean') return raw
    }
  } catch {
    const match = trimmed.match(/"isLiquid"\s*:\s*(true|false)/i)
    if (match?.[1]) {
      return match[1].toLowerCase() === 'true'
    }
  }
  return null
}
