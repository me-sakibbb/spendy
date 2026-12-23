import type { EntryKind } from './transactions'

/** Minimum trimmed note length before predicting an account from past titles. */
export const MIN_ACCOUNT_PREDICT_NOTE_LENGTH = 2

const MIN_SIMILARITY = 0.35
const RELATIVE_BAND = 0.65
const RECENCY_HALF_SCALE_DAYS = 90
const MS_PER_DAY = 86_400_000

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

export type NoteAccountHistoryEntry = {
  note: string
  accountId: string
  asset: string
  kind: EntryKind
  occurredAt: string
}

export type PredictedAccount = {
  accountId: string
  asset: string
  confidence: number
  matchCount: number
}

function normalizeTitle(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ')
}

function rawWords(normalized: string): string[] {
  // \p{M} keeps combining marks (e.g. Bangla vowel signs) inside their word.
  return normalized.split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length >= 2)
}

function tokenize(normalized: string, keepNumeric: boolean): string[] {
  const seen = new Set<string>()
  for (const word of rawWords(normalized)) {
    if (STOPWORDS.has(word)) continue
    if (!keepNumeric && /^\d+$/.test(word)) continue
    seen.add(word)
  }
  return [...seen]
}

function trigrams(text: string): Set<string> {
  const set = new Set<string>()
  if (text.length < 2) return set
  const padded = ` ${text} `
  for (let i = 0; i <= padded.length - 3; i += 1) {
    set.add(padded.slice(i, i + 3))
  }
  return set
}

function trigramDice(a: string, b: string): number {
  const setA = trigrams(a)
  const setB = trigrams(b)
  if (setA.size === 0 || setB.size === 0) return 0
  let overlap = 0
  for (const gram of setA) {
    if (setB.has(gram)) overlap += 1
  }
  return (2 * overlap) / (setA.size + setB.size)
}

function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1
  const minLen = Math.min(a.length, b.length)
  const maxLen = Math.max(a.length, b.length)
  if (minLen >= 3 && (b.startsWith(a) || a.startsWith(b))) {
    return Math.max(0.68, 0.88 * (minLen / maxLen))
  }
  const dice = trigramDice(a, b)
  return dice >= 0.55 ? dice * 0.85 : 0
}

/**
 * Similarity score in [0, 1] between a typed transaction note and a past transaction title.
 * Combines stopword-filtered Unicode token matching (handling prefixes and typos) with
 * character trigram Dice similarity (handling compound words and minor spelling drift).
 */
export function noteTitleSimilarity(query: string, candidate: string): number {
  const q = normalizeTitle(query)
  const p = normalizeTitle(candidate)
  if (q.length < MIN_ACCOUNT_PREDICT_NOTE_LENGTH || p.length === 0) return 0
  if (q === p) return 1

  const qRaw = rawWords(q)
  const qAllNumeric = qRaw.length > 0 && qRaw.every((w) => /^\d+$/.test(w))
  const qTokens = tokenize(q, qAllNumeric)
  const pTokens = tokenize(p, qAllNumeric)
  if (qTokens.length === 0 || pTokens.length === 0) return 0

  let qSum = 0
  for (const qt of qTokens) {
    let best = 0
    for (const pt of pTokens) {
      const s = tokenSimilarity(qt, pt)
      if (s > best) best = s
    }
    qSum += best
  }
  const qCov = qSum / qTokens.length

  let tokenScore = 0
  if (qCov > 0) {
    let pSum = 0
    for (const pt of pTokens) {
      let best = 0
      for (const qt of qTokens) {
        const s = tokenSimilarity(pt, qt)
        if (s > best) best = s
      }
      pSum += best
    }
    const pCov = pSum / pTokens.length
    tokenScore = 0.7 * qCov + 0.3 * pCov
  }

  const trigramScore = trigramDice(qTokens.join(' '), pTokens.join(' ')) * 0.95
  return Math.min(0.95, Math.max(tokenScore, trigramScore))
}

/**
 * Predicts the best eligible account (and asset) for a manual entry from past transactions
 * with similar titles, weighting stronger title matches, higher frequency, and recency.
 */
export function predictAccountFromNote({
  note,
  kind,
  history,
  eligibleAccountIds,
  nowMs = Date.now(),
}: {
  note: string
  kind: EntryKind
  history: readonly NoteAccountHistoryEntry[]
  eligibleAccountIds: ReadonlySet<string>
  nowMs?: number
}): PredictedAccount | null {
  if (normalizeTitle(note).length < MIN_ACCOUNT_PREDICT_NOTE_LENGTH) return null
  if (eligibleAccountIds.size === 0 || history.length === 0) return null

  const matches: { entry: NoteAccountHistoryEntry; sim: number }[] = []
  let bestSim = 0
  for (const entry of history) {
    if (entry.kind !== kind || !eligibleAccountIds.has(entry.accountId)) continue
    const sim = noteTitleSimilarity(note, entry.note)
    if (sim < MIN_SIMILARITY) continue
    if (sim > bestSim) bestSim = sim
    matches.push({ entry, sim })
  }
  if (matches.length === 0) return null

  const cutoff = Math.max(MIN_SIMILARITY, bestSim * RELATIVE_BAND)
  const buckets = new Map<
    string,
    {
      accountId: string
      asset: string
      score: number
      count: number
      maxSim: number
      latestMs: number
    }
  >()

  for (const { entry, sim } of matches) {
    if (sim < cutoff) continue
    const parsedMs = Date.parse(entry.occurredAt)
    const occurredMs = Number.isNaN(parsedMs) ? nowMs : parsedMs
    const ageDays = Math.max(0, (nowMs - occurredMs) / MS_PER_DAY)
    const recency = 0.35 + 0.65 * Math.exp(-ageDays / RECENCY_HALF_SCALE_DAYS)
    const weight = sim * sim * sim * recency

    const key = `${entry.accountId}\u0000${entry.asset}`
    const current = buckets.get(key)
    if (current) {
      current.score += weight
      current.count += 1
      if (sim > current.maxSim) current.maxSim = sim
      if (occurredMs > current.latestMs) current.latestMs = occurredMs
    } else {
      buckets.set(key, {
        accountId: entry.accountId,
        asset: entry.asset,
        score: weight,
        count: 1,
        maxSim: sim,
        latestMs: occurredMs,
      })
    }
  }

  let winner: {
    accountId: string
    asset: string
    score: number
    count: number
    maxSim: number
    latestMs: number
  } | null = null
  for (const bucket of buckets.values()) {
    if (!winner) {
      winner = bucket
      continue
    }
    if (bucket.score !== winner.score) {
      if (bucket.score > winner.score) winner = bucket
    } else if (bucket.latestMs !== winner.latestMs) {
      if (bucket.latestMs > winner.latestMs) winner = bucket
    } else if (bucket.count !== winner.count) {
      if (bucket.count > winner.count) winner = bucket
    } else if (bucket.accountId.localeCompare(winner.accountId) < 0) {
      winner = bucket
    }
  }

  return winner
    ? {
        accountId: winner.accountId,
        asset: winner.asset,
        confidence: winner.maxSim,
        matchCount: winner.count,
      }
    : null
}
