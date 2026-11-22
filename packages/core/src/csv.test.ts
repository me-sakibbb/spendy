import { describe, expect, it } from 'vitest'

import {
  buildTransactionsCsv,
  CSV_HEADERS,
  exportDateRange,
  exportFilename,
  type CsvTransactionRow,
} from './csv'

describe('exportDateRange', () => {
  const now = new Date('2026-11-23T06:00:00.000Z') // 2026-11-23 12:00 Dhaka

  it('computes Dhaka month bounds for this_month', () => {
    expect(exportDateRange('this_month', now)).toEqual({
      start: '2026-10-31T18:00:00.000Z',
      end: '2026-11-30T18:00:00.000Z',
    })
  })

  it('covers 3 calendar months for last_3_months', () => {
    expect(exportDateRange('last_3_months', now)).toEqual({
      start: '2026-08-31T18:00:00.000Z',
      end: '2026-11-30T18:00:00.000Z',
    })
  })

  it('covers Jan 1 through Dec 31 Dhaka time for this_year', () => {
    expect(exportDateRange('this_year', now)).toEqual({
      start: '2025-12-31T18:00:00.000Z',
      end: '2026-12-31T18:00:00.000Z',
    })
  })

  it('returns wide bounds for all_time', () => {
    const bounds = exportDateRange('all_time', now)
    expect(bounds.start).toBe('1970-01-01T00:00:00.000Z')
    expect(bounds.end).toBe('2100-01-01T00:00:00.000Z')
  })
})

describe('exportFilename', () => {
  it('uses the Dhaka date and range slug', () => {
    const now = new Date('2026-11-22T20:00:00.000Z') // 2026-11-23 02:00 Dhaka
    expect(exportFilename('last_3_months', now)).toBe('spendy-last-3-months-2026-11-23.csv')
  })
})

describe('buildTransactionsCsv', () => {
  it('includes UTF-8 BOM, headers, Dhaka timestamps, and exact decimal money', () => {
    const rows: CsvTransactionRow[] = [
      {
        occurredAt: '2026-11-22T18:30:00.000Z', // 2026-11-23 00:30 Dhaka
        kind: 'expense',
        accountName: 'bKash',
        amount: -25050n,
        currency: 'BDT',
        scale: 2,
        baseAmount: -25050n,
        rateToBase: null,
        categoryPath: 'Food & Dining > Lunch',
        peerAccountName: null,
        note: 'Biryani, "special"\nwith tea',
        tags: ['office', 'lunch'],
        source: 'manual',
      },
      {
        occurredAt: '2026-11-22T06:05:00.000Z', // 2026-11-22 12:05 Dhaka
        kind: 'transfer_out',
        accountName: 'USD Card',
        amount: -1000n,
        currency: 'USD',
        scale: 2,
        baseAmount: -122450n,
        rateToBase: '122.45',
        categoryPath: null,
        peerAccountName: 'Cash',
        note: '=SUM(A1:A2)',
        tags: [],
        source: 'manual',
      },
    ]

    const csv = buildTransactionsCsv(rows)
    expect(csv.startsWith('\uFEFF')).toBe(true)

    const body = csv.slice(1)
    expect(body.startsWith(`${CSV_HEADERS.join(',')}\r\n`)).toBe(true)
    expect(body).toContain(
      '2026-11-23,00:30,expense,bKash,-250.50,BDT,-250.50,,Food & Dining > Lunch,,"Biryani, ""special""\nwith tea",office; lunch,manual',
    )
    // Negative numbers remain plain numbers; formula text gets a leading single quote.
    expect(body).toContain(
      "2026-11-22,12:05,transfer_out,USD Card,-10.00,USD,-1224.50,122.45,,Cash,'=SUM(A1:A2),,manual",
    )
  })

  it('outputs only the header row when there are no transactions', () => {
    expect(buildTransactionsCsv([])).toBe(`\uFEFF${CSV_HEADERS.join(',')}\r\n`)
  })
})
