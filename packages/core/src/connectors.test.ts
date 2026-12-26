import { describe, expect, it } from 'vitest'

import {
  buildRapidPassImportTitle,
  connectorDedupeInput,
  decodeFeliCaTimestamp,
  findConnectorDuplicateMatch,
  parseRapidPassBlock,
  parseRapidPassFeliCaBlocks,
  resolveRapidPassCategoryId,
} from './connectors'

function buildFeliCaBlockHex(opts: {
  headerHex: string
  yearOffset: number
  month: number
  day: number
  hour: number
  fromCode: number
  toCode: number
  balanceTaka: number
}): string {
  const bytes = new Uint8Array(16)
  for (let i = 0; i < 4; i++) {
    bytes[i] = parseInt(opts.headerHex.slice(i * 2, i * 2 + 2), 16)
  }
  const tsVal =
    ((opts.yearOffset & 0x1f) << 17) |
    ((opts.month & 0x0f) << 13) |
    ((opts.day & 0x1f) << 8) |
    ((opts.hour & 0x1f) << 3)
  bytes[4] = (tsVal >> 16) & 0xff
  bytes[5] = (tsVal >> 8) & 0xff
  bytes[6] = tsVal & 0xff
  bytes[8] = opts.fromCode & 0xff
  bytes[10] = opts.toCode & 0xff
  bytes[11] = opts.balanceTaka & 0xff
  bytes[12] = (opts.balanceTaka >> 8) & 0xff
  bytes[13] = (opts.balanceTaka >> 16) & 0xff

  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('')
}

describe('Rapid Pass FeliCa parser', () => {
  it('decodes bit-packed timestamps in Asia/Dhaka', () => {
    // 2026-12-26 14:00 +06:00 -> 2026-12-26T08:00:00.000Z
    const tsVal = (26 << 17) | (12 << 13) | (26 << 8) | (14 << 3)
    const decoded = decodeFeliCaTimestamp(tsVal, 2000)
    expect(decoded).toEqual({
      iso: '2026-12-26T08:00:00.000Z',
      year: 2026,
    })
  })

  it('ignores zeroed and pre-2021 blocks', () => {
    expect(parseRapidPassBlock('00'.repeat(16), 2000)).toBeNull()
    const oldBlock = buildFeliCaBlockHex({
      headerHex: '08521000',
      yearOffset: 19,
      month: 5,
      day: 1,
      hour: 9,
      fromCode: 40,
      toCode: 10,
      balanceTaka: 100,
    })
    expect(parseRapidPassBlock(oldBlock, 2000)).toBeNull()
  })

  it('parses trips and recharges from consecutive balance deltas', () => {
    const tripBlock = buildFeliCaBlockHex({
      headerHex: '08521000',
      yearOffset: 26,
      month: 12,
      day: 26,
      hour: 15,
      fromCode: 40, // Farmgate
      toCode: 10, // Motijheel
      balanceTaka: 470,
    })
    const rechargeBlock = buildFeliCaBlockHex({
      headerHex: '42600200',
      yearOffset: 26,
      month: 12,
      day: 26,
      hour: 10,
      fromCode: 0,
      toCode: 0,
      balanceTaka: 500,
    })
    const baseBlock = buildFeliCaBlockHex({
      headerHex: '08521000',
      yearOffset: 26,
      month: 12,
      day: 25,
      hour: 18,
      fromCode: 10,
      toCode: 40,
      balanceTaka: 200,
    })

    const { balanceMinor, events } = parseRapidPassFeliCaBlocks(
      '0123456789ABCDEF',
      [tripBlock, rechargeBlock, baseBlock, '00'.repeat(16)],
      { baseYear: 2000 },
    )

    expect(balanceMinor).toBe(47000n)
    expect(events).toHaveLength(2)

    expect(events[0]!.kind).toBe('trip')
    expect(events[0]!.amountMinor).toBe(3000n)
    expect(events[0]!.balanceAfterMinor).toBe(47000n)
    expect(buildRapidPassImportTitle(events[0]!)).toBe('Metro: Farmgate → Motijheel')

    expect(events[1]!.kind).toBe('recharge')
    expect(events[1]!.amountMinor).toBe(30000n)
    expect(events[1]!.balanceAfterMinor).toBe(50000n)
    expect(buildRapidPassImportTitle(events[1]!)).toBe('Rapid Pass recharge')
  })

  it('resolves Transport category for trips and null for recharge transfers', () => {
    const categories = [
      {
        id: 'cat-trans',
        parentId: null,
        kind: 'expense' as const,
        name: 'Transport',
        systemKey: 'transport',
        archived: false,
      },
      {
        id: 'cat-other',
        parentId: null,
        kind: 'expense' as const,
        name: 'Other',
        systemKey: 'other',
        archived: false,
      },
    ]
    const tripEvent = {
      kind: 'trip' as const,
      headerKind: 'metro_commute' as const,
      headerHex: '08521000',
      amountMinor: 3000n,
      balanceAfterMinor: 47000n,
      occurredAt: '2026-12-26T09:00:00.000Z',
      fromStation: 'Farmgate',
      toStation: 'Motijheel',
      eventKey: 'k1',
    }
    const rechargeEvent = { ...tripEvent, kind: 'recharge' as const, eventKey: 'k2' }

    expect(
      resolveRapidPassCategoryId(categories, [], tripEvent, 'Metro: Farmgate → Motijheel'),
    ).toBe('cat-trans')
    expect(
      resolveRapidPassCategoryId(categories, [], rechargeEvent, 'Rapid Pass recharge'),
    ).toBeNull()
  })
})

describe('Connector 2-layer deduplication', () => {
  it('builds deterministic Layer-1 dedupe strings', () => {
    expect(connectorDedupeInput('rapid_pass', 'ab12', 'evt1')).toBe(
      'connector:rapid_pass:AB12:evt1',
    )
  })

  it('deduplicates recharges across notification and NFC within 7 days', () => {
    const matched = findConnectorDuplicateMatch(
      {
        accountId: 'acc-rp',
        kind: 'recharge',
        amountMinor: 50000n,
        balanceAfterMinor: 60000n,
        occurredAt: '2026-12-26T10:00:00.000Z',
      },
      [
        {
          id: 'imp-1',
          accountId: 'acc-rp',
          kind: 'transfer',
          amount: 50000n,
          receivedAt: '2026-12-24T12:00:00.000Z',
          status: 'confirmed',
        },
      ],
      [],
    )
    expect(matched).toBe(true)
  })

  it('deduplicates trips against confirmed ledger transactions within 2 hours, but not distinct rides', () => {
    const sameRide = findConnectorDuplicateMatch(
      {
        accountId: 'acc-rp',
        kind: 'trip',
        amountMinor: 3000n,
        balanceAfterMinor: 47000n,
        occurredAt: '2026-12-26T09:00:00.000Z',
      },
      [],
      [
        {
          id: 'tx-1',
          accountId: 'acc-rp',
          kind: 'expense',
          amount: -3000n,
          occurredAt: '2026-12-26T09:30:00.000Z',
        },
      ],
    )
    expect(sameRide).toBe(true)

    const eveningRide = findConnectorDuplicateMatch(
      {
        accountId: 'acc-rp',
        kind: 'trip',
        amountMinor: 3000n,
        balanceAfterMinor: 44000n,
        occurredAt: '2026-12-26T18:00:00.000Z',
      },
      [],
      [
        {
          id: 'tx-1',
          accountId: 'acc-rp',
          kind: 'expense',
          amount: -3000n,
          occurredAt: '2026-12-26T09:30:00.000Z',
        },
      ],
    )
    expect(eveningRide).toBe(false)
  })
})
