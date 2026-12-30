import { describe, expect, it } from 'vitest'

import {
  allocateContactRepayment,
  allocateCrossCurrencyContactRepayment,
  contactFormSchema,
  convertLoanAmount,
  evaluateCloseLoanPrompt,
  groupLoanReminders,
  loanDueState,
  loanFormSchema,
  loanNetWorthTotals,
  normalizePhone,
  repaymentFormSchema,
  resolveLoanFxRate,
  summarizeContactBalances,
  summarizeLoan,
} from './loans'
import { netWorth } from './net-worth'

const RATES = { usdBdt: '120', pricesUsdt: {} }

describe('summarizeLoan', () => {
  it('derives open, partial, settled, written-off and overpaid states', () => {
    expect(summarizeLoan(100_000n, [])).toEqual({
      repaid: 0n,
      writtenOff: 0n,
      remaining: 100_000n,
      overpaid: 0n,
      progress: 0,
      status: 'open',
    })

    expect(summarizeLoan(100_000n, [25_000n, -25_000n])).toEqual({
      repaid: 50_000n,
      writtenOff: 0n,
      remaining: 50_000n,
      overpaid: 0n,
      progress: 0.5,
      status: 'partial',
    })

    expect(summarizeLoan(100_000n, [100_000n])).toEqual({
      repaid: 100_000n,
      writtenOff: 0n,
      remaining: 0n,
      overpaid: 0n,
      progress: 1,
      status: 'settled',
    })

    // Write-offs close the remaining balance without counting as repaid or overpaid.
    expect(summarizeLoan(100_000n, [95_000n], [5_000n])).toEqual({
      repaid: 95_000n,
      writtenOff: 5_000n,
      remaining: 0n,
      overpaid: 0n,
      progress: 1,
      status: 'settled',
    })

    // Overpayment marks settled with 0 remaining and records the excess (decision 2026-11-22).
    expect(summarizeLoan(100_000n, [120_000n])).toEqual({
      repaid: 120_000n,
      writtenOff: 0n,
      remaining: 0n,
      overpaid: 20_000n,
      progress: 1,
      status: 'settled',
    })
  })
})

describe('evaluateCloseLoanPrompt', () => {
  it('prompts to close lent loans and alerts on borrowed loans when within 10% of remaining', () => {
    // Exactly 90% paid (10% remaining) -> triggers
    expect(evaluateCloseLoanPrompt(100_000n, 90_000n, 'lent')).toEqual({
      shouldPromptClose: true,
      shouldAlertForgiven: false,
      shortfall: 10_000n,
    })
    expect(evaluateCloseLoanPrompt(100_000n, 95_000n, 'borrowed')).toEqual({
      shouldPromptClose: false,
      shouldAlertForgiven: true,
      shortfall: 5_000n,
    })

    // 89.9% paid (>10% remaining) -> does not trigger
    expect(evaluateCloseLoanPrompt(100_000n, 89_900n, 'lent')).toEqual({
      shouldPromptClose: false,
      shouldAlertForgiven: false,
      shortfall: 10_100n,
    })

    // Full or overpayment -> does not trigger
    expect(evaluateCloseLoanPrompt(100_000n, 100_000n, 'lent')).toEqual({
      shouldPromptClose: false,
      shouldAlertForgiven: false,
      shortfall: 0n,
    })
    expect(evaluateCloseLoanPrompt(100_000n, 110_000n, 'borrowed')).toEqual({
      shouldPromptClose: false,
      shouldAlertForgiven: false,
      shortfall: 0n,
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

describe('groupLoanReminders', () => {
  it('sums multiple loans for the same person/direction/asset and keeps earliest due date', () => {
    const grouped = groupLoanReminders([
      {
        id: 'l-2',
        contactId: 'c-1',
        contactName: 'Rahim',
        direction: 'borrowed',
        asset: 'BDT',
        scale: 2,
        remaining: 500_00n,
        dueDaysDelta: 2,
        dueState: 'due_soon',
        dueLabel: 'Due in 2 days',
        note: 'Coffee',
      },
      {
        id: 'l-1',
        contactId: 'c-1',
        contactName: 'Rahim',
        direction: 'borrowed',
        asset: 'BDT',
        scale: 2,
        remaining: 1_000_00n,
        dueDaysDelta: 0,
        dueState: 'due_today',
        dueLabel: 'Due today',
        note: 'Lunch',
      },
      {
        id: 'l-3',
        contactId: 'c-1',
        contactName: 'Rahim',
        direction: 'borrowed',
        asset: 'BDT',
        scale: 2,
        remaining: 2_000_00n,
        dueDaysDelta: 1,
        dueState: 'due_soon',
        dueLabel: 'Due tomorrow',
        note: 'Ride',
      },
    ])

    expect(grouped).toEqual([
      {
        key: 'c-1:borrowed:BDT',
        contactId: 'c-1',
        contactName: 'Rahim',
        direction: 'borrowed',
        asset: 'BDT',
        scale: 2,
        totalRemaining: 3_500_00n,
        loanIds: ['l-2', 'l-1', 'l-3'],
        loanCount: 3,
        earliestDueDaysDelta: 0,
        earliestDueState: 'due_today',
        earliestDueLabel: 'Due today',
        singleNote: null,
      },
    ])
  })

  it('keeps different directions and currencies separate, and preserves note for single loans', () => {
    const grouped = groupLoanReminders([
      {
        id: 'l-lent',
        contactId: 'c-1',
        contactName: 'Rahim',
        direction: 'lent',
        asset: 'BDT',
        scale: 2,
        remaining: 50_000n,
        dueDaysDelta: 1,
        dueState: 'due_soon',
        dueLabel: 'Due tomorrow',
        note: 'Dinner',
      },
      {
        id: 'l-usd',
        contactId: 'c-1',
        contactName: 'Rahim',
        direction: 'borrowed',
        asset: 'USD',
        scale: 2,
        remaining: 1_000n,
        dueDaysDelta: -1,
        dueState: 'overdue',
        dueLabel: '1 day overdue',
        note: 'Subscription',
      },
    ])

    expect(grouped).toHaveLength(2)
    expect(grouped[0]).toMatchObject({
      key: 'c-1:borrowed:USD',
      loanCount: 1,
      singleNote: 'Subscription',
      earliestDueDaysDelta: -1,
    })
    expect(grouped[1]).toMatchObject({
      key: 'c-1:lent:BDT',
      loanCount: 1,
      singleNote: 'Dinner',
      earliestDueDaysDelta: 1,
    })
  })
})

describe('loanNetWorthTotals with custom rateToBase', () => {
  it('uses saved rateToBase when provided and falls back to live usdBdt when omitted', () => {
    const res = loanNetWorthTotals(
      [
        { direction: 'lent', asset: 'USD', remaining: 10_000n, rateToBase: '133' },
        { direction: 'borrowed', asset: 'USD', remaining: 5_000n, rateToBase: null },
      ],
      RATES,
    )
    expect(res).toEqual({
      receivablesBase: 1_330_000n,
      payablesBase: 600_000n,
      missingRates: [],
    })
  })
})

describe('cross-currency loan helpers', () => {
  it('converts between BDT and USD minor units', () => {
    // 9177 BDT at 133 BDT/USD = $69.00
    expect(convertLoanAmount(917_700n, 'BDT', 'USD', '133')).toBe(6_900n)
    // $69.00 at 133 BDT/USD = 9177 BDT
    expect(convertLoanAmount(6_900n, 'USD', 'BDT', '133')).toBe(917_700n)
    // Same currency returns unchanged even without rate
    expect(convertLoanAmount(50_000n, 'BDT', 'BDT', null)).toBe(50_000n)
    // Missing or invalid rate returns null
    expect(convertLoanAmount(50_000n, 'BDT', 'USD', null)).toBeNull()
    expect(convertLoanAmount(50_000n, 'BDT', 'USD', '0')).toBeNull()
  })

  it('resolves saved loan FX rate with fallback to live rate', () => {
    expect(
      resolveLoanFxRate(
        [
          { asset: 'USD', rateToBase: null },
          { asset: 'USD', rateToBase: '133' },
        ],
        '122',
      ),
    ).toBe('133')
    expect(resolveLoanFxRate([{ asset: 'USD', rateToBase: null }], '122')).toBe('122')
    expect(resolveLoanFxRate([{ asset: 'BDT', rateToBase: '999' }], '122')).toBe('122')
  })

  it('allocates cross-currency repayments FIFO and conserves total account amount', () => {
    // Same-currency delegation
    expect(
      allocateCrossCurrencyContactRepayment(
        [{ id: 'l1', remaining: 5_000n, openedAt: '2026-01-01T00:00:00Z' }],
        5_000n,
        'USD',
        'USD',
        null,
      ),
    ).toEqual([{ loanId: 'l1', accountAmount: 5_000n, loanAmount: 5_000n, settles: true }])

    // Single loan: 9177 BDT at 133 -> $69.00
    expect(
      allocateCrossCurrencyContactRepayment(
        [{ id: 'l1', remaining: 6_900n, openedAt: '2026-01-01T00:00:00Z' }],
        917_700n,
        'BDT',
        'USD',
        '133',
      ),
    ).toEqual([{ loanId: 'l1', accountAmount: 917_700n, loanAmount: 6_900n, settles: true }])

    // Multi-loan FIFO: $50 + $50 = $100 at 122.45 = 12,245 BDT (conserves exact BDT total)
    const multi = allocateCrossCurrencyContactRepayment(
      [
        { id: 'l1', remaining: 3_000n, openedAt: '2026-01-01T00:00:00Z' },
        { id: 'l2', remaining: 5_000n, openedAt: '2026-01-02T00:00:00Z' },
      ],
      857_150n, // 8571.50 BDT / 122.45 = $70.00
      'BDT',
      'USD',
      '122.45',
    )
    expect(multi).toHaveLength(2)
    expect(multi[0]!.loanAmount).toBe(3_000n)
    expect(multi[0]!.settles).toBe(true)
    expect(multi[1]!.loanAmount).toBe(4_000n)
    expect(multi[1]!.settles).toBe(false)
    expect(multi[0]!.accountAmount + multi[1]!.accountAmount).toBe(857_150n)
  })
})
