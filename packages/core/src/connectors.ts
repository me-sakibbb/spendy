import { z } from 'zod'

import {
  fallbackCategory,
  noteKeywords,
  type CategoryCandidate,
  type CategoryRule,
} from './categorize'

/**
 * App & device connectors (F56, docs/features/14-connectors.md).
 * Pure TS domain logic, FeliCa card block parser for Dhaka Rapid Pass / MRT Pass,
 * and 2-layer cross-source deduplication.
 */

export const CONNECTOR_PROVIDERS = ['rapid_pass'] as const
export type ConnectorProvider = (typeof CONNECTOR_PROVIDERS)[number]

export const RAPID_PASS_PACKAGE_NAME = 'com.bd.rapidpass.app'
export const RAPID_PASS_APP_NAME = 'Rapid Pass'
export const MAX_CONNECTOR_NAME_LENGTH = 60

export const CONNECTOR_TRIP_DEDUPE_WINDOW_MS = 2 * 60 * 60_000
export const CONNECTOR_RECHARGE_DEDUPE_WINDOW_MS = 7 * 24 * 60 * 60_000

export type ConnectorCatalogItem = {
  provider: ConnectorProvider
  name: string
  subtitle: string
  icon: string
  supportsNfc: boolean
  supportsNotificationWatch: boolean
}

export const CONNECTOR_CATALOG: readonly ConnectorCatalogItem[] = [
  {
    provider: 'rapid_pass',
    name: 'Rapid Pass / MRT Pass',
    subtitle: 'Tap card via NFC to import Metro/bus trips & recharges, plus app alerts',
    icon: 'train-front',
    supportsNfc: true,
    supportsNotificationWatch: true,
  },
] as const

export const connectorFormSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, 'Enter a name for this connector')
    .max(MAX_CONNECTOR_NAME_LENGTH, 'Name is too long'),
  accountId: z.string().uuid('Pick the Rapid Pass account'),
  fundingAccountId: z.string().uuid().nullable(),
  watchAppNotifications: z.boolean().default(false),
})
export type ConnectorFormValues = z.infer<typeof connectorFormSchema>

export const DHAKA_MRT_STATIONS: Record<number, string> = {
  10: 'Motijheel',
  20: 'Bangladesh Secretariat',
  25: 'Dhaka University',
  30: 'Shahbagh',
  35: 'Karwan Bazar',
  40: 'Farmgate',
  45: 'Bijoy Sarani',
  50: 'Agargaon',
  55: 'Shewrapara',
  60: 'Kazipara',
  65: 'Mirpur 10',
  70: 'Mirpur 11',
  75: 'Pallabi',
  80: 'Uttara South',
  85: 'Uttara Center',
  90: 'Uttara North',
  // Hatirjheel circular bus stops
  13: 'Mohanagar (HJ)',
  16: 'Rampura (HJ)',
  17: 'Badda (HJ)',
  19: 'Police Plaza (HJ)',
  28: 'FDC (HJ)',
}

export type FeliCaHeaderKind =
  | 'metro_commute'
  | 'bus_start'
  | 'bus_end'
  | 'balance_update_mrt'
  | 'balance_update_rapid'
  | 'unknown'

const HEADER_KIND_MAP: Record<string, FeliCaHeaderKind> = {
  '08521000': 'metro_commute',
  '08D22000': 'bus_start',
  '42D63000': 'bus_end',
  '1D600201': 'balance_update_mrt',
  '42600200': 'balance_update_rapid',
}

export type ParsedFeliCaBlock = {
  headerHex: string
  headerKind: FeliCaHeaderKind
  occurredAt: string
  year: number
  fromStationCode: number
  toStationCode: number
  fromStation: string | null
  toStation: string | null
  /** Balance after this block in BDT poisha (bigint). */
  balanceAfterMinor: bigint
  blockHex: string
}

export type RapidPassCardEvent = {
  kind: 'trip' | 'recharge'
  headerKind: FeliCaHeaderKind
  headerHex: string
  /** Positive BDT poisha (bigint). */
  amountMinor: bigint
  balanceAfterMinor: bigint
  occurredAt: string
  fromStation: string | null
  toStation: string | null
  eventKey: string
}

export function getDhakaStationName(code: number): string | null {
  if (code <= 0) return null
  return DHAKA_MRT_STATIONS[code] ?? null
}

/**
 * Decodes 24-bit FeliCa transit timestamp (`bytes[4..6]` big-endian) into an Asia/Dhaka (+06:00)
 * ISO instant and year. Bit layout: hour = bits 3..7, day = 8..12, month = 13..16, yearOffset = 17..21.
 */
export function decodeFeliCaTimestamp(
  value: number,
  baseYear = 2000,
): { iso: string; year: number } | null {
  const hour = (value >> 3) & 0x1f
  const day = (value >> 8) & 0x1f
  const month = (value >> 13) & 0x0f
  const yearOffset = (value >> 17) & 0x1f
  const year = baseYear + yearOffset

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23) return null
  const pad = (n: number) => String(n).padStart(2, '0')
  const iso = `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:00:00+06:00`
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return null
  return { iso: new Date(ms).toISOString(), year }
}

function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim().replace(/\s+/g, '')
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    return null
  }
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

function bytesToHexUpper(bytes: Uint8Array): string {
  let out = ''
  for (const b of bytes) {
    out += b.toString(16).padStart(2, '0').toUpperCase()
  }
  return out
}

/**
 * Parses a single 16-byte Dhaka Rapid Pass / MRT Pass FeliCa history block.
 * Returns null for zeroed or pre-2021 invalid blocks.
 */
export function parseRapidPassBlock(blockHex: string, baseYear = 2000): ParsedFeliCaBlock | null {
  const b = hexToBytes(blockHex)
  if (!b || b.length !== 16) return null
  if (b.every((byte) => byte === 0)) return null

  const headerHex = bytesToHexUpper(b.subarray(0, 4))
  const headerKind: FeliCaHeaderKind = HEADER_KIND_MAP[headerHex] ?? 'unknown'

  const tsVal = (b[4]! << 16) | (b[5]! << 8) | b[6]!
  const decoded = decodeFeliCaTimestamp(tsVal, baseYear)
  if (!decoded || decoded.year <= 2020) return null

  const fromStationCode = b[8]!
  const toStationCode = b[10]!
  const balanceTaka = b[11]! | (b[12]! << 8) | (b[13]! << 16)
  const balanceAfterMinor = BigInt(balanceTaka) * 100n

  return {
    headerHex,
    headerKind,
    occurredAt: decoded.iso,
    year: decoded.year,
    fromStationCode,
    toStationCode,
    fromStation: getDhakaStationName(fromStationCode),
    toStation: getDhakaStationName(toStationCode),
    balanceAfterMinor,
    blockHex: bytesToHexUpper(b),
  }
}

/**
 * Parses newest-first 16-byte FeliCa history blocks from service `0x220F` into live card balance
 * and chronological trip/recharge events (computed from consecutive block balance deltas).
 */
export function parseRapidPassFeliCaBlocks(
  idmHex: string,
  blocksHex: readonly string[],
  opts?: { baseYear?: number },
): { balanceMinor: bigint | null; events: RapidPassCardEvent[] } {
  const baseYear = opts?.baseYear ?? 2000
  const parsed: ParsedFeliCaBlock[] = []
  for (const hex of blocksHex) {
    const block = parseRapidPassBlock(hex, baseYear)
    if (block) parsed.push(block)
  }

  if (parsed.length === 0) {
    return { balanceMinor: null, events: [] }
  }

  const balanceMinor = parsed[0]!.balanceAfterMinor
  const events: RapidPassCardEvent[] = []
  const cleanIdm = idmHex.trim().toUpperCase()

  for (let i = 0; i < parsed.length - 1; i++) {
    const curr = parsed[i]!
    const prev = parsed[i + 1]!
    const delta = curr.balanceAfterMinor - prev.balanceAfterMinor
    if (delta === 0n) continue

    const isRecharge =
      delta > 0n ||
      curr.headerKind === 'balance_update_mrt' ||
      curr.headerKind === 'balance_update_rapid'
    const amountMinor = delta < 0n ? -delta : delta
    if (amountMinor <= 0n) continue

    const kind: 'trip' | 'recharge' = isRecharge ? 'recharge' : 'trip'
    const eventKey = `${cleanIdm}:${curr.headerHex}:${curr.occurredAt}:${curr.balanceAfterMinor.toString()}:${amountMinor.toString()}`

    events.push({
      kind,
      headerKind: curr.headerKind,
      headerHex: curr.headerHex,
      amountMinor,
      balanceAfterMinor: curr.balanceAfterMinor,
      occurredAt: curr.occurredAt,
      fromStation: curr.fromStation,
      toStation: curr.toStation,
      eventKey,
    })
  }

  return { balanceMinor, events }
}

/** Deterministic Layer-1 SHA-256 input for `sms_imports.sms_hash`. */
export function connectorDedupeInput(
  provider: ConnectorProvider,
  externalId: string,
  eventKey: string,
): string {
  return `connector:${provider}:${externalId.trim().toUpperCase()}:${eventKey}`
}

export function buildRapidPassImportTitle(event: RapidPassCardEvent): string {
  if (event.kind === 'recharge') return 'Rapid Pass recharge'
  const isBus = event.headerKind === 'bus_start' || event.headerKind === 'bus_end'
  const prefix = isBus ? 'Hatirjheel Bus' : 'Metro'
  if (event.fromStation && event.toStation && event.fromStation !== event.toStation) {
    return `${prefix}: ${event.fromStation} → ${event.toStation}`
  }
  if (event.fromStation) return `${prefix}: ${event.fromStation}`
  if (event.toStation) return `${prefix}: ${event.toStation}`
  return isBus ? 'Hatirjheel Bus trip' : 'Metro trip'
}

/** Picks a Transport/Metro category or learned rule for trips; returns null for recharge transfers. */
export function resolveRapidPassCategoryId(
  categories: readonly CategoryCandidate[],
  rules: readonly CategoryRule[],
  event: RapidPassCardEvent,
  title: string,
): string | null {
  if (event.kind === 'recharge') return null

  const liveExpense = categories.filter((c) => c.kind === 'expense' && !c.archived)
  const keywords = new Set(noteKeywords(title))
  let bestRule: CategoryRule | null = null
  for (const rule of rules) {
    if (!keywords.has(rule.pattern)) continue
    if (!liveExpense.some((c) => c.id === rule.categoryId)) continue
    if (!bestRule || rule.hits > bestRule.hits) bestRule = rule
  }
  if (bestRule) return bestRule.categoryId

  const transport =
    liveExpense.find((c) => c.systemKey === 'transport') ??
    liveExpense.find((c) => /transport|metro|transit|commute|travel/i.test(c.name))
  if (transport) return transport.id

  return fallbackCategory(categories, 'expense')?.id ?? null
}

export type ConnectorExistingImportCandidate = {
  id: string
  accountId: string | null
  kind: string | null
  amount: bigint | null
  receivedAt: string
  status: string
  connectorMeta?: Record<string, unknown> | null
}

export type ConnectorExistingTransactionCandidate = {
  id: string
  accountId: string
  kind: string
  amount: bigint
  occurredAt: string
}

/**
 * Layer-2 cross-source deduplication:
 * Prevents duplicate entries across NFC taps, Rapid Pass app notifications,
 * and already-confirmed ledger transactions on the same Rapid Pass account.
 */
export function findConnectorDuplicateMatch(
  candidate: {
    accountId: string
    kind: 'trip' | 'recharge'
    amountMinor: bigint
    balanceAfterMinor: bigint
    occurredAt: string
  },
  existingImports: readonly ConnectorExistingImportCandidate[],
  existingTransactions: readonly ConnectorExistingTransactionCandidate[],
): boolean {
  const candidateMs = Date.parse(candidate.occurredAt)
  if (!Number.isFinite(candidateMs)) return false

  const windowMs =
    candidate.kind === 'recharge'
      ? CONNECTOR_RECHARGE_DEDUPE_WINDOW_MS
      : CONNECTOR_TRIP_DEDUPE_WINDOW_MS

  for (const imp of existingImports) {
    if (imp.accountId !== candidate.accountId) continue
    if (imp.amount === null) continue
    const absImp = imp.amount < 0n ? -imp.amount : imp.amount
    if (absImp !== candidate.amountMinor) continue

    const metaBal = imp.connectorMeta?.balanceAfterMinor
    if (
      typeof metaBal === 'string' &&
      metaBal === candidate.balanceAfterMinor.toString() &&
      Math.abs(Date.parse(imp.receivedAt) - candidateMs) <= CONNECTOR_TRIP_DEDUPE_WINDOW_MS
    ) {
      return true
    }

    const kindMatch =
      candidate.kind === 'recharge'
        ? imp.kind === 'transfer' || imp.kind === 'income'
        : imp.kind === 'expense'
    if (!kindMatch) continue

    const impMs = Date.parse(imp.receivedAt)
    if (Number.isFinite(impMs) && Math.abs(impMs - candidateMs) <= windowMs) {
      return true
    }
  }

  for (const tx of existingTransactions) {
    if (tx.accountId !== candidate.accountId) continue
    const absTx = tx.amount < 0n ? -tx.amount : tx.amount
    if (absTx !== candidate.amountMinor) continue

    const kindMatch =
      candidate.kind === 'recharge'
        ? tx.kind === 'transfer_in' || tx.kind === 'income'
        : tx.kind === 'expense'
    if (!kindMatch) continue

    const txMs = Date.parse(tx.occurredAt)
    if (Number.isFinite(txMs) && Math.abs(txMs - candidateMs) <= windowMs) {
      return true
    }
  }

  return false
}
