import { z } from 'zod'

import type { AccountType } from './accounts'
import type { CategoryCandidate, CategoryRule } from './categorize'
import { FIAT_CURRENCIES, type FiatCurrency } from './constants'
import { parseAmount } from './money'
import { ACTIVITY_KINDS, type ActivityKind } from './transactions'

/**
 * Transactional SMS parsing (F51, system-design 4.7 & 9). Pure TS helpers shared by
 * Android scanner, /api/ai/parse-sms route, and Settings/Review UI.
 */

export const SMS_OVERLAP_MS = 60_000
export const MAX_SMS_SENDER_LENGTH = 60
export const MAX_SMS_BODY_LENGTH = 1000
export const MAX_SMS_TITLE_LENGTH = 120

export type SmsTransferDirection = 'out' | 'in'
export type SmsImportStatus = 'pending' | 'confirmed' | 'dismissed' | 'ignored'
export type SmsParseMethod = 'ai' | 'regex' | 'none'

export type ParsedSmsTransaction =
  | {
      isTransactional: true
      kind: ActivityKind
      transferDirection: SmsTransferDirection | null
      /** Unsigned minor units in `asset`. */
      amount: bigint
      /** Unsigned minor units in `asset`. */
      fee: bigint
      asset: FiatCurrency
      title: string
      categoryId: string | null
    }
  | {
      isTransactional: false
    }

/** Form validation for adding/editing a transactional SMS sender in Settings. */
export const smsSenderFormSchema = z.object({
  senderAddress: z
    .string()
    .trim()
    .min(1, 'Enter a sender ID or phone number')
    .max(MAX_SMS_SENDER_LENGTH, `Use at most ${MAX_SMS_SENDER_LENGTH} characters`),
  accountId: z.guid('Pick an account'),
  label: z
    .string()
    .trim()
    .max(MAX_SMS_SENDER_LENGTH, `Use at most ${MAX_SMS_SENDER_LENGTH} characters`),
})

export type SmsSenderFormInput = z.input<typeof smsSenderFormSchema>
export type SmsSenderFormValues = z.output<typeof smsSenderFormSchema>

/** Request payload for `POST /api/ai/parse-sms`. */
export const smsParseRequestSchema = z.object({
  sender: z.string().trim().min(1).max(MAX_SMS_SENDER_LENGTH),
  body: z.string().trim().min(1).max(MAX_SMS_BODY_LENGTH),
  accountName: z.string().trim().min(1).max(MAX_SMS_SENDER_LENGTH),
  accountAsset: z.enum(['BDT', 'USD']),
})

export type SmsParseRequest = z.infer<typeof smsParseRequestSchema>

/** Serialized transaction fields returned over JSON (minor units as strings). */
export type SmsParseApiResult =
  | {
      isTransactional: true
      kind: ActivityKind
      transferDirection: SmsTransferDirection | null
      amount: string
      fee: string
      asset: FiatCurrency
      title: string
      categoryId: string | null
    }
  | { isTransactional: false }

export type SmsParseResponse =
  | { status: 'ok'; result: SmsParseApiResult }
  | { status: 'disabled' }
  | { status: 'limited' }
  | { status: 'unavailable' }

/**
 * Normalizes an SMS sender address for matching:
 * - Numeric phone numbers: strips punctuation; normalizes BD `+8801XXXXXXXXX` / `8801XXXXXXXXX` to `01XXXXXXXXX`.
 * - Alphanumeric sender IDs (e.g. `bKash`, `CityBank`): trimmed lowercase.
 */
export function normalizeSmsSender(address: string): string {
  const trimmed = address.trim().replace(/\s+/g, ' ')
  if (!trimmed) return ''
  const hasLetters = /[a-zA-Z]/.test(trimmed)
  const digits = trimmed.replace(/\D/g, '')
  if (!hasLetters && digits.length >= 4) {
    if (digits.startsWith('8801') && digits.length === 13) {
      return digits.slice(2)
    }
    return digits
  }
  return trimmed.toLowerCase()
}

/** True when an incoming Android SMS address matches a configured normalized sender. */
export function smsSenderMatches(incomingAddress: string, configuredNormalized: string): boolean {
  const norm = normalizeSmsSender(incomingAddress)
  if (!norm || !configuredNormalized) return false
  if (norm === configuredNormalized) return true
  if (
    /^\d+$/.test(norm) &&
    /^\d+$/.test(configuredNormalized) &&
    norm.length >= 10 &&
    configuredNormalized.length >= 10
  ) {
    return norm.slice(-10) === configuredNormalized.slice(-10)
  }
  return false
}

/** Canonical string hashed with SHA-256 for DB-level SMS deduplication. */
export function smsDedupeInput(
  normalizedAddress: string,
  receivedAtMs: number,
  body: string,
): string {
  return `${normalizedAddress}|${Math.trunc(receivedAtMs)}|${body.trim().replace(/\s+/g, ' ')}`
}

const KNOWN_MFS_SENDERS: { pattern: RegExp; aliases: readonly string[] }[] = [
  { pattern: /\bbkash\b/i, aliases: ['bKash'] },
  { pattern: /\bnagad\b/i, aliases: ['NAGAD'] },
  { pattern: /\brocket\b/i, aliases: ['Rocket', '16216'] },
  { pattern: /\bupay\b/i, aliases: ['upay'] },
  { pattern: /\bcellfin\b/i, aliases: ['CellFin'] },
  { pattern: /\bmcash\b/i, aliases: ['mCash'] },
  { pattern: /\bsurecash\b/i, aliases: ['SureCash'] },
  { pattern: /\btap\b/i, aliases: ['tap'] },
  { pattern: /\bok\s*wallet\b/i, aliases: ['OK Wallet'] },
]

const COMMON_BANK_SENDERS = [
  'CityBank',
  'BRAC BANK',
  'EBL',
  'DBBL',
  'IBBL',
  'MTB',
  'UCB',
  'PrimeBank',
  'SCB',
] as const

const GENERIC_ACCOUNT_WORDS = new Set([
  'bank',
  'account',
  'card',
  'personal',
  'savings',
  'checking',
  'current',
  'wallet',
  'mobile',
  'my',
  'bdt',
  'usd',
])

export type SmsSenderSuggestion = {
  /** Pre-filled sender ID when there's a clear match (e.g. bKash, Rocket); null for banks. */
  defaultSender: string | null
  /** Ordered deduplicated list of suggested sender chips. */
  suggestions: string[]
  /** True when the user should pick from the list (e.g. bank accounts). */
  askFromList: boolean
}

/**
 * Suggests a default SMS sender and ordered chip list for a non-cash account (F51).
 * MFS wallets (bKash, Rocket, Nagad, etc.) auto-select their matching sender; bank accounts
 * leave `defaultSender` null and prompt the user to pick from recent/common bank senders.
 */
export function suggestSmsSenderForAccount({
  accountName,
  accountType,
  recentSenders = [],
}: {
  accountName: string
  accountType: AccountType
  recentSenders?: readonly string[]
}): SmsSenderSuggestion {
  const pushUnique = (list: string[], seen: Set<string>, candidate: string) => {
    const trimmed = candidate.trim()
    const norm = normalizeSmsSender(trimmed)
    if (!trimmed || !norm || seen.has(norm)) return
    seen.add(norm)
    list.push(trimmed)
  }

  const mfs = accountType !== 'bank' ? KNOWN_MFS_SENDERS.find((m) => m.pattern.test(accountName)) : undefined
  if (mfs) {
    const aliasNorms = new Set(mfs.aliases.map(normalizeSmsSender))
    const matchedRecent = recentSenders.filter((r) => aliasNorms.has(normalizeSmsSender(r)))
    const defaultSender = matchedRecent[0] ?? mfs.aliases[0] ?? null

    const suggestions: string[] = []
    const seen = new Set<string>()
    if (defaultSender) pushUnique(suggestions, seen, defaultSender)
    for (const a of mfs.aliases) pushUnique(suggestions, seen, a)
    for (const r of matchedRecent) pushUnique(suggestions, seen, r)
    for (const r of recentSenders) pushUnique(suggestions, seen, r)

    return { defaultSender, suggestions, askFromList: false }
  }

  // Bank or other non-MFS account: ask from the list, prioritizing senders matching account words.
  const tokens = accountName
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !GENERIC_ACCOUNT_WORDS.has(t))

  const matchesAccount = (sender: string) => {
    const norm = sender.toLowerCase()
    return tokens.some((t) => norm.includes(t))
  }

  const suggestions: string[] = []
  const seen = new Set<string>()
  for (const r of recentSenders) {
    if (matchesAccount(r)) pushUnique(suggestions, seen, r)
  }
  for (const r of recentSenders) {
    pushUnique(suggestions, seen, r)
  }
  if (accountType === 'bank' && recentSenders.length === 0) {
    for (const b of COMMON_BANK_SENDERS) {
      if (matchesAccount(b)) pushUnique(suggestions, seen, b)
    }
    for (const b of COMMON_BANK_SENDERS) {
      pushUnique(suggestions, seen, b)
    }
  }

  return { defaultSender: null, suggestions, askFromList: true }
}

const OTP_PATTERN =
  /\b(otp|one[- ]time(?:\s+password)?|verification\s+code|security\s+code|login\s+code|passcode|pin\s+is|do\s+not\s+share\s+(?:this|your)?\s*(?:otp|code|pin))\b/i
const CURRENCY_AMOUNT_PATTERN =
  /(?:tk\.?|bdt|৳|usd|\$)\s*[\d,]+(?:\.\d{1,2})?|[\d,]+(?:\.\d{1,2})?\s*(?:tk\.?|bdt|taka|usd)/i
const TX_VERB_PATTERN =
  /\b(paid|payment|debited|credited|deducted|dr\.?|cr\.?|txn|transaction|received|sent|cash\s*out|cash\s*in|add\s*money|withdrawn|withdrawal|purchase|spent|transferred|transfer|trf|ibft|npsb|beftn|rtgs|pos|atm|recharge|flexiload|bill\s*pay|charged|deposited|salary|refund|cashback)\b/i

/**
 * Fast on-device pre-filter so OTPs and promotional/balance SMS are ignored without calling AI
 * and without storing their body. Any message with a currency amount (or a transaction verb)
 * is allowed through so AI/regex can classify it accurately.
 */
export function isLikelyOtpOrNonTransactional(body: string): boolean {
  const trimmed = body.trim()
  if (!trimmed) return true
  const hasCurrencyAmount = CURRENCY_AMOUNT_PATTERN.test(trimmed)
  const hasDigits = /\d/.test(trimmed)
  if (!hasDigits) return true

  if (OTP_PATTERN.test(trimmed)) {
    const looksLikeRealTx = hasCurrencyAmount && TX_VERB_PATTERN.test(trimmed)
    if (!looksLikeRealTx) return true
  }

  // Only drop non-OTP messages when they have neither a currency amount nor a transaction verb.
  if (!hasCurrencyAmount && !TX_VERB_PATTERN.test(trimmed)) {
    return true
  }

  return false
}

function cleanMerchantTitle(raw: string): string {
  return raw
    .replace(
      /\b(?:is\s+successful|successful|completed|fee|trxid|txnid|txn\s*id|ref|reference|available\s+limit|avl(?:\s+bal)?|current\s+balance|bal(?:ance)?|a\/c|acct?|date|time)\b.*$/i,
      '',
    )
    .trim()
    .replace(/[.,;:\-–]+$/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, MAX_SMS_TITLE_LENGTH)
}

function extractAmountString(body: string, asset: FiatCurrency): string | null {
  // Strip balance/limit tails so we don't accidentally grab the remaining balance as the tx amount.
  const withoutBalance = body.replace(
    /(?:current\s+|available\s+|new\s+|total\s+)?(?:bal(?:ance)?|limit)\s*(?:is|:)?\s*(?:tk\.?|bdt|৳|usd|\$)?\s*[\d,]+(?:\.\d{1,2})?/gi,
    ' ',
  )

  const currencyFirst =
    asset === 'USD'
      ? /(?:usd|\$)\s*([\d,]+(?:\.\d{1,2})?)/i
      : /(?:tk\.?|bdt|৳)\s*([\d,]+(?:\.\d{1,2})?)/i
  const matchFirst = withoutBalance.match(currencyFirst)
  if (matchFirst?.[1]) return matchFirst[1].replace(/,/g, '')

  const amountFirst =
    asset === 'USD'
      ? /([\d,]+(?:\.\d{1,2})?)\s*(?:usd)/i
      : /([\d,]+(?:\.\d{1,2})?)\s*(?:tk\.?|bdt|taka)/i
  const matchSecond = withoutBalance.match(amountFirst)
  if (matchSecond?.[1]) return matchSecond[1].replace(/,/g, '')

  return null
}

function extractFeeString(body: string): string | null {
  const match = body.match(
    /(?:fee|charge|comm(?:ission)?|vat)\s*(?:is|:)?\s*(?:tk\.?|bdt|৳|usd|\$)?\s*([\d,]+(?:\.\d{1,2})?)/i,
  )
  return match?.[1] ? match[1].replace(/,/g, '') : null
}

/**
 * On-device regex parser for Bangladesh MFS (bKash, Nagad, Rocket, Upay) & bank/card SMS.
 * Used in `on_device` ("Private") mode and as an offline/error fallback for `ai` mode.
 */
export function parseSmsRegex({
  sender,
  body,
  defaultAsset,
}: {
  sender: string
  body: string
  defaultAsset: FiatCurrency
}): ParsedSmsTransaction {
  const trimmed = body.trim()
  if (!trimmed || isLikelyOtpOrNonTransactional(trimmed)) {
    return { isTransactional: false }
  }

  // Detect failed / declined / cancelled messages.
  if (/\b(failed|declined|unsuccessful|cancelled|canceled|insufficient)\b/i.test(trimmed)) {
    return { isTransactional: false }
  }

  const hasUsd = /\bUSD\b|\$/i.test(trimmed) && !/\bBDT\b|\bTk\.?\b|৳/i.test(trimmed)
  const asset: FiatCurrency = hasUsd ? 'USD' : defaultAsset === 'USD' && !/\bBDT\b|\bTk\.?\b|৳/i.test(trimmed) ? 'USD' : 'BDT'
  const scale = FIAT_CURRENCIES[asset].scale

  const amountStr = extractAmountString(trimmed, asset)
  if (!amountStr) return { isTransactional: false }
  const amount = parseAmount(amountStr, scale)
  if (!amount || amount <= 0n) return { isTransactional: false }

  const feeStr = extractFeeString(trimmed)
  const feeParsed = feeStr ? parseAmount(feeStr, scale) : 0n
  const fee = feeParsed && feeParsed > 0n && feeParsed < amount ? feeParsed : 0n

  // Classify kind + transferDirection
  let kind: ActivityKind = 'expense'
  let transferDirection: SmsTransferDirection | null = null

  if (
    /\b(cash\s*out|atm\s*withdrawal|withdrawn\s+from\s+atm|fund\s+transfer\s+to|fund\s*trf|transferred\s+to|ibft|npsb|beftn|rtgs|card\s+bill|send\s+to\s+bank|add\s+money\s+to)\b/i.test(
      trimmed,
    )
  ) {
    kind = 'transfer'
    transferDirection = 'out'
  } else if (
    /\b(add\s+money\s+from|cash\s*in\s+from\s+bank|received\s+from\s+bank|transferred\s+from)\b/i.test(
      trimmed,
    )
  ) {
    kind = 'transfer'
    transferDirection = 'in'
  } else if (
    /\b(received|credited|cr\.?|deposited|salary|refund|cashback|cash\s*in)\b/i.test(trimmed) &&
    !/\b(paid|payment|debited|deducted|dr\.?|purchase|spent|withdrawn)\b/i.test(trimmed)
  ) {
    kind = 'income'
  } else {
    kind = 'expense'
  }

  // Build a clean short title
  let title = ''
  const merchantMatch =
    trimmed.match(/\b(?:at|to|from)\s+([A-Za-z0-9][A-Za-z0-9 &.'_-]{1,40})/i) ??
    trimmed.match(/\b(?:merchant|agent|biller)\s*:?\s*([A-Za-z0-9][A-Za-z0-9 &.'_-]{1,40})/i)
  if (merchantMatch?.[1]) {
    const cleaned = cleanMerchantTitle(merchantMatch[1])
    if (cleaned.length >= 2 && !/^(your|the|a\/c|account|bank|card)$/i.test(cleaned)) {
      title = cleaned
    }
  }

  if (!title) {
    const cleanSender = sender.trim() || 'SMS'
    if (kind === 'transfer') {
      title = transferDirection === 'out' ? `${cleanSender} Cash Out` : `${cleanSender} Add Money`
    } else if (kind === 'income') {
      title = `${cleanSender} Received`
    } else {
      title = `${cleanSender} Payment`
    }
  }

  return {
    isTransactional: true,
    kind,
    transferDirection,
    amount,
    fee,
    asset,
    title,
    categoryId: null,
  }
}

export type SmsParsePrompt = {
  system: string
  user: string
  expenseIndexToId: Map<number, string>
  incomeIndexToId: Map<number, string>
}

function buildIndexedCategories(
  categories: readonly CategoryCandidate[],
  kind: 'expense' | 'income',
): {
  entries: { id: number; name: string; isSubcategory?: boolean }[]
  indexToId: Map<number, string>
  labelById: Map<string, string>
} {
  const live = categories.filter((c) => c.kind === kind && !c.archived)
  const byId = new Map(live.map((c) => [c.id, c]))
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

  const indexToId = new Map<number, string>()
  const labelById = new Map<string, string>()
  const entries = ordered.map((c, i) => {
    const idx = i + 1
    indexToId.set(idx, c.id)
    const parent = c.parentId ? byId.get(c.parentId) : undefined
    const name = parent ? `${parent.name} > ${c.name}` : c.name
    labelById.set(c.id, name)
    return {
      id: idx,
      name,
      ...(parent ? { isSubcategory: true } : {}),
    }
  })

  return { entries, indexToId, labelById }
}

const MAX_RECENT_TITLES = 25

function buildTitleExamples(recentTitles: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of recentTitles) {
    const clean = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_SMS_TITLE_LENGTH)
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length >= MAX_RECENT_TITLES) break
  }
  return out
}

/** Builds the system + user prompt for Groq SMS transaction extraction & categorization (F51). */
export function smsParsePrompt({
  sender,
  body,
  accountName,
  accountAsset,
  categories,
  rules = [],
  recentTitles = [],
}: {
  sender: string
  body: string
  accountName: string
  accountAsset: FiatCurrency
  categories: readonly CategoryCandidate[]
  rules?: readonly CategoryRule[]
  recentTitles?: readonly string[]
}): SmsParsePrompt {
  const expense = buildIndexedCategories(categories, 'expense')
  const income = buildIndexedCategories(categories, 'income')

  const hints = [...rules]
    .filter((r) => expense.labelById.has(r.categoryId) || income.labelById.has(r.categoryId))
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 10)
    .map((r) => ({
      keyword: r.pattern,
      category: expense.labelById.get(r.categoryId) ?? income.labelById.get(r.categoryId) ?? '',
      times: r.hits,
    }))

  const titleExamples = buildTitleExamples(recentTitles)

  const system = [
    'You are Spendy, a personal finance app used in Bangladesh.',
    'Extract structured transaction data from a single bank, card, or MFS (bKash, Nagad, Rocket, Upay) SMS.',
    'Ignore OTPs, verification codes, promotional offers, failed/declined alerts, and balance-only inquiries by returning {"isTransactional":false}.',
    'For real transactions, classify kind as "expense" (payment, purchase, send money, mobile recharge, bill pay), "income" (salary, received money, refund, cashback, interest), or "transfer" (ATM withdrawal, cash out to cash, add money from bank/card, inter-account bank/card transfer).',
    'When kind is "transfer", set transferDirection to "out" (money leaving this account) or "in" (money entering this account). Otherwise omit it or set null.',
    'Extract amount as a plain positive decimal string (e.g. "1250.50") excluding any fee if listed separately, and fee as a plain decimal string (e.g. "18.50" or "0").',
    'Set currency to "BDT" or "USD" (defaulting to the account asset if unclear).',
    'Write a natural, human-friendly 1-5 word title — NEVER copy rigid ALL-CAPS POS/bank codes or suffixes like "BEST FRIED CHICKEN", "POS TXN UNIMART LTD", TrxID, or remaining balance.',
    'If userTitleStyleExamples are provided, match the user’s personal naming style (casing, brevity, wording, English/Banglish phrasing) as closely as you can infer, and reuse a matching title when the SMS clearly refers to the same merchant or purpose.',
    'For "expense", pick the best categoryId from expenseCategories (preferring specific subcategories when clear). For "income", pick from incomeCategories. For "transfer", set categoryId to null.',
    'Reply with ONLY valid JSON: {"isTransactional":boolean,"kind":"expense"|"income"|"transfer","transferDirection":"out"|"in"|null,"amount":"123.45","fee":"0","currency":"BDT"|"USD","title":"...","categoryId":number|null}.',
  ].join(' ')

  const user = JSON.stringify({
    sender: sender.trim(),
    accountName: accountName.trim(),
    accountAsset,
    sms: body.trim().replace(/\s+/g, ' '),
    expenseCategories: expense.entries,
    incomeCategories: income.entries,
    ...(hints.length > 0 ? { pastUserPreferences: hints } : {}),
    ...(titleExamples.length > 0 ? { userTitleStyleExamples: titleExamples } : {}),
  })

  return {
    system,
    user,
    expenseIndexToId: expense.indexToId,
    incomeIndexToId: income.indexToId,
  }
}

/**
 * Parses and validates Groq's JSON response into a typed `ParsedSmsTransaction`.
 * Returns null if malformed so callers can fall back to `parseSmsRegex`.
 */
export function parseSmsAiOutput(
  text: string,
  expenseIndexToId: ReadonlyMap<number, string>,
  incomeIndexToId: ReadonlyMap<number, string>,
  defaultAsset: FiatCurrency,
): ParsedSmsTransaction | null {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
  if (!trimmed) return null

  let raw: unknown
  try {
    raw = JSON.parse(trimmed)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object') return null

  const obj = raw as Record<string, unknown>
  if (obj.isTransactional === false) {
    return { isTransactional: false }
  }
  if (obj.isTransactional !== true) return null

  const kindRaw = obj.kind
  if (typeof kindRaw !== 'string' || !(ACTIVITY_KINDS as readonly string[]).includes(kindRaw)) {
    return null
  }
  const kind = kindRaw as ActivityKind

  const currencyRaw = obj.currency
  const asset: FiatCurrency =
    currencyRaw === 'USD' || currencyRaw === 'BDT' ? currencyRaw : defaultAsset
  const scale = FIAT_CURRENCIES[asset].scale

  const amountInput =
    typeof obj.amount === 'number'
      ? obj.amount.toString()
      : typeof obj.amount === 'string'
        ? obj.amount.replace(/,/g, '').trim()
        : ''
  const amount = parseAmount(amountInput, scale)
  if (!amount || amount <= 0n) return null

  const feeInput =
    typeof obj.fee === 'number'
      ? obj.fee.toString()
      : typeof obj.fee === 'string'
        ? obj.fee.replace(/,/g, '').trim()
        : '0'
  const feeParsed = feeInput ? parseAmount(feeInput, scale) : 0n
  const fee = feeParsed && feeParsed > 0n ? feeParsed : 0n

  let transferDirection: SmsTransferDirection | null = null
  if (kind === 'transfer') {
    transferDirection = obj.transferDirection === 'in' ? 'in' : 'out'
  }

  const title =
    typeof obj.title === 'string' && obj.title.trim().length > 0
      ? obj.title.trim().replace(/\s+/g, ' ').slice(0, MAX_SMS_TITLE_LENGTH)
      : 'SMS Transaction'

  let categoryId: string | null = null
  if (kind !== 'transfer' && obj.categoryId !== null && obj.categoryId !== undefined) {
    const idx =
      typeof obj.categoryId === 'number'
        ? obj.categoryId
        : typeof obj.categoryId === 'string'
          ? Number(obj.categoryId)
          : NaN
    if (Number.isInteger(idx)) {
      const map = kind === 'expense' ? expenseIndexToId : incomeIndexToId
      categoryId = map.get(idx) ?? null
    }
  }

  return {
    isTransactional: true,
    kind,
    transferDirection,
    amount,
    fee,
    asset,
    title,
    categoryId,
  }
}
