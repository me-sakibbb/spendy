import { describe, expect, it } from 'vitest'

import {
  allocateContactRepayment,
  contactFormSchema,
  loanDueState,
  loanFormSchema,
  loanNetWorthTotals,
  normalizePhone,
  repaymentFormSchema,
  summarizeContactBalances,
  summarizeLoan,
} from './loans'
import { netWorth } from './net-worth'

const RATES = { usdBdt: '120', pricesUsdt: {} }

describe('summarizeLoan', () => {
  it('derives open, partial, settled and overpaid states', () => {
    expect(summarizeLoan(100_000n, [])).toEqual({
      repaid: 0n,
      remaining: 100_000n,
      overpaid: 0n,
      progress: 0,
      status: 'open',
    })

    expect(summarizeLoan(100_000n, [25_000n, -25_000n])).toEqual({
      repaid: 50_000n,
      remaining: 50_000n,
      overpaid: 0n,
      progress: 0.5,
      status: 'partial',
    })

    expect(summarizeLoan(100_000n, [100_000n])).toEqual({
      repaid: 100_000n,
      remaining: 0n,
      overpaid: 0n,
      progress: 1,
      status: 'settled',
    })

    // Overpayment marks settled with 0 remaining and records the excess (decision 2026-11-22).
    expect(summarizeLoan(100_000n, [120_000n])).toEqual({
      repaid: 120_000n,
      remaining: 0n,
      overpaid: 20_000n,
      progress: 1,
      status: 'settled',
    })
  })
})

describe('loanDueState', () => {
  it('classifies overdue, due today, due soon, upcoming and settled', () => {
    expect(loanDueState('2026-11-20T06:00:00Z', 'open', '2026-11-22')).toEqual({
      state: 'overdue',
      daysDelta: -2,
    })
    expect(loanDueState('2026-11-22T06:00:00Z', 'partial', '2026-11-22')).toEqual({
      state: 'due_today',
      daysDelta: 0,
    })
    expect(loanDueState('2026-11-25T06:00:00Z', 'open', '2026-11-22')).toEqual({
      state: 'due_soon',
      daysDelta: 3,
    })
    expect(loanDueState('2026-11-30T06:00:00Z', 'open', '2026-11-22')).toEqual({
      state: 'upcoming',
      daysDelta: 8,
    })
    expect(loanDueState('2026-11-20T06:00:00Z', 'settled', '2026-11-22')).toEqual({
      state: 'none',
      daysDelta: null,
    })
    expect(loanDueState(null, 'open', '2026-11-22')).toEqual({
      state: 'none',
      daysDelta: null,
    })
  })
})

describe('loanNetWorthTotals and net worth invariance', () => {
  it('values BDT and USD loans at today FX and keeps net worth unchanged on lend/borrow', () => {
    const totals = loanNetWorthTotals(
      [
        { direction: 'lent', asset: 'BDT', remaining: 50_000n },
        { direction: 'lent', asset: 'USD', remaining: 1_000n }, // $10 = ৳1,200 = 120,000 poisha
        { direction: 'borrowed', asset: 'BDT', remaining: 30_000n },
        { direction: 'borrowed', asset: 'BDT', remaining: 0n },
      ],
      RATES,
    )
    expect(totals).toEqual({
      receivablesBase: 170_000n,
      payablesBase: 30_000n,
      missingRates: [],
    })

    // Before lending ৳500: Cash has ৳1,000 -> net worth ৳1,000
    const before = netWorth({
      holdings: [{ accountId: 'a1', asset: 'BDT', scale: 2, balance: 100_000n, counted: true }],
      rates: RATES,
    })
    // After lending ৳500: Cash has ৳500, receivables = ৳500 -> net worth still ৳1,000
    const after = netWorth({
      holdings: [{ accountId: 'a1', asset: 'BDT', scale: 2, balance: 50_000n, counted: true }],
      rates: RATES,
      receivables: 50_000n,
      payables: 0n,
    })
    expect(after.total).toBe(before.total)
  })

  it('reports missing rates for USD loans when usdBdt is null', () => {
    const totals = loanNetWorthTotals([{ direction: 'lent', asset: 'USD', remaining: 500n }], {
      usdBdt: null,
      pricesUsdt: {},
    })
    expect(totals.receivablesBase).toBe(0n)
    expect(totals.missingRates).toEqual(['USD'])
  })
})

describe('summarizeContactBalances', () => {
  it('aggregates per-contact running balance and earliest due date', () => {
    const map = summarizeContactBalances(
      ['c1', 'c2'],
      [
        {
          contactId: 'c1',
          direction: 'lent',
          asset: 'BDT',
          remaining: 100_000n,
          status: 'open',
          dueAt: '2026-12-05T06:00:00Z',
        },
        {
          contactId: 'c1',
          direction: 'borrowed',
          asset: 'BDT',
          remaining: 40_000n,
          status: 'partial',
          dueAt: '2026-11-28T06:00:00Z',
        },
        {
          contactId: 'c1',
          direction: 'lent',
          asset: 'BDT',
          remaining: 0n,
          status: 'settled',
          dueAt: '2026-11-01T06:00:00Z',
        },
      ],
      RATES,
    )
    expect(map.get('c1')).toEqual({
      contactId: 'c1',
      netBase: 60_000n,
      receivablesBase: 100_000n,
      payablesBase: 40_000n,
      openCount: 2,
      totalCount: 3,
      nextDueAt: '2026-11-28T06:00:00Z',
      missingRates: [],
    })
    expect(map.get('c2')?.netBase).toBe(0n)
    expect(map.get('c2')?.openCount).toBe(0)
  })
})

describe('allocateContactRepayment', () => {
  const LOANS = [
    { id: 'l-new', remaining: 40_000n, openedAt: '2026-11-10T06:00:00Z' },
    { id: 'l-settled', remaining: 0n, openedAt: '2026-11-01T06:00:00Z' },
    { id: 'l-old', remaining: 30_000n, openedAt: '2026-11-02T06:00:00Z' },
    { id: 'l-mid', remaining: 50_000n, openedAt: '2026-11-05T06:00:00Z' },
  ]

  it('returns empty for zero/negative amounts or no open loans', () => {
    expect(allocateContactRepayment(LOANS, 0n)).toEqual([])
    expect(allocateContactRepayment(LOANS, -100n)).toEqual([])
    expect(
      allocateContactRepayment(
        [{ id: 'done', remaining: 0n, openedAt: '2026-11-01T06:00:00Z' }],
        500n,
      ),
    ).toEqual([])
  })

  it('skips settled loans and applies partial payment to oldest loan', () => {
    expect(allocateContactRepayment(LOANS, 10_000n)).toEqual([
      { loanId: 'l-old', amount: 10_000n, settles: false },
    ])
  })

  it('settles oldest loan exactly without touching newer loans', () => {
    expect(allocateContactRepayment(LOANS, 30_000n)).toEqual([
      { loanId: 'l-old', amount: 30_000n, settles: true },
    ])
  })

  it('spans multiple loans oldest-first', () => {
    expect(allocateContactRepayment(LOANS, 65_000n)).toEqual([
      { loanId: 'l-old', amount: 30_000n, settles: true },
      { loanId: 'l-mid', amount: 35_000n, settles: false },
    ])
  })

  it('settles all open loans in exact full amount', () => {
    expect(allocateContactRepayment(LOANS, 120_000n)).toEqual([
      { loanId: 'l-old', amount: 30_000n, settles: true },
      { loanId: 'l-mid', amount: 50_000n, settles: true },
      { loanId: 'l-new', amount: 40_000n, settles: true },
    ])
  })

  it('attaches overpayment excess to the newest loan', () => {
    expect(allocateContactRepayment(LOANS, 135_000n)).toEqual([
      { loanId: 'l-old', amount: 30_000n, settles: true },
      { loanId: 'l-mid', amount: 50_000n, settles: true },
      { loanId: 'l-new', amount: 55_000n, settles: true },
    ])
  })

  it('breaks equal openedAt ties deterministically by id', () => {
    const tied = [
      { id: 'b', remaining: 20_000n, openedAt: '2026-11-05T06:00:00Z' },
      { id: 'a', remaining: 20_000n, openedAt: '2026-11-05T06:00:00Z' },
    ]
    expect(allocateContactRepayment(tied, 25_000n)).toEqual([
      { loanId: 'a', amount: 20_000n, settles: true },
      { loanId: 'b', amount: 5_000n, settles: false },
    ])
  })
})

describe('normalizePhone and schemas', () => {
  it('strips spaces and punctuation from phone numbers', () => {
    expect(normalizePhone('+880 1711-223 344')).toBe('+8801711223344')
    expect(normalizePhone(null)).toBe('')
  })

  it('validates contact, loan and repayment forms', () => {
    expect(contactFormSchema.safeParse({ name: 'Rahim', phone: '+8801711000000' }).success).toBe(
      true,
    )
    expect(contactFormSchema.safeParse({ name: '   ', phone: '' }).success).toBe(false)

    const validUuid = '019a0000-0000-7000-8000-000000000001'
    expect(
      loanFormSchema.safeParse({
        direction: 'lent',
        contactId: validUuid,
        accountId: validUuid,
        asset: 'BDT',
        amount: '500',
        fee: '5',
        openedAt: new Date(),
        dueAt: null,
        note: 'Lunch',
      }).success,
    ).toBe(true)

    // Pre-existing/past loan with no source account (accountId: '') and explicit currency.
    expect(
      loanFormSchema.safeParse({
        direction: 'borrowed',
        contactId: validUuid,
        accountId: '',
        asset: 'USD',
        amount: '100',
        fee: '0',
        openedAt: new Date(Date.now() - 86_400_000),
        dueAt: null,
        note: 'Old loan',
      }).success,
    ).toBe(true)

    expect(
      repaymentFormSchema.safeParse({
        accountId: validUuid,
        amount: '250.50',
        fee: '0',
        occurredAt: new Date(),
        note: '',
      }).success,
    ).toBe(true)
  })
})
