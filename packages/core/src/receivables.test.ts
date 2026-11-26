import { describe, expect, it } from 'vitest'

import {
  proRataReceiptSplit,
  receivableDueState,
  receivableNetWorthTotals,
  summarizeReceivable,
} from './receivables'
import type { Rates } from './net-worth'

const RATES: Rates = {
  usdBdt: '120',
  usdtBdt: '120',
  pricesUsdt: {},
  stockPrices: {},
}

describe('summarizeReceivable', () => {
  it('handles pending receivable with planned disbursements', () => {
    const s = summarizeReceivable({
      expectedAmount: 10_000_00n,
      settledAt: null,
      plannedDisbursements: [3_000_00n, 2_000_00n],
      receiptIncomes: [],
      receiptHolds: [],
      disbursementsOut: [],
    })
    expect(s.status).toBe('pending')
    expect(s.receivedGross).toBe(0n)
    expect(s.remainingToReceive).toBe(10_000_00n)
    expect(s.plannedDisbursement).toBe(5_000_00n)
    expect(s.netDisbursementBalance).toBe(0n)
  })

  it('tracks pre-disbursement before receipt as negative netDisbursementBalance', () => {
    const s = summarizeReceivable({
      expectedAmount: 100_000_00n,
      settledAt: null,
      plannedDisbursements: [50_000_00n],
      receiptIncomes: [],
      receiptHolds: [],
      disbursementsOut: [-20_000_00n],
    })
    expect(s.status).toBe('pending')
    expect(s.disbursedTotal).toBe(20_000_00n)
    expect(s.remainingToDisburse).toBe(30_000_00n)
    expect(s.netDisbursementBalance).toBe(-20_000_00n)

    const nw = receivableNetWorthTotals(
      [{ asset: 'BDT', netDisbursementBalance: s.netDisbursementBalance }],
      RATES,
    )
    expect(nw.preDisbursedAdvanceBase).toBe(20_000_00n)
    expect(nw.unpaidDisbursementPayableBase).toBe(0n)
  })

  it('nets pre-disbursement automatically when receipt arrives', () => {
    const s = summarizeReceivable({
      expectedAmount: 100_000_00n,
      settledAt: null,
      plannedDisbursements: [50_000_00n],
      receiptIncomes: [50_000_00n],
      receiptHolds: [50_000_00n],
      disbursementsOut: [-20_000_00n],
    })
    expect(s.status).toBe('to_disburse')
    expect(s.receivedGross).toBe(100_000_00n)
    expect(s.netDisbursementBalance).toBe(30_000_00n)

    const nw = receivableNetWorthTotals(
      [{ asset: 'BDT', netDisbursementBalance: s.netDisbursementBalance }],
      RATES,
    )
    expect(nw.preDisbursedAdvanceBase).toBe(0n)
    expect(nw.unpaidDisbursementPayableBase).toBe(30_000_00n)
  })

  it('marks settled when fully received, fully disbursed, and zero variance', () => {
    const s = summarizeReceivable({
      expectedAmount: 100_000_00n,
      settledAt: null,
      plannedDisbursements: [50_000_00n],
      receiptIncomes: [50_000_00n],
      receiptHolds: [50_000_00n],
      disbursementsOut: [-50_000_00n],
    })
    expect(s.status).toBe('settled')
    expect(s.hasVariance).toBe(false)
    expect(s.netDisbursementBalance).toBe(0n)
  })

  it('detects variance when actual disbursement differs from held funds', () => {
    const s = summarizeReceivable({
      expectedAmount: 100_000_00n,
      settledAt: null,
      plannedDisbursements: [50_000_00n],
      receiptIncomes: [50_000_00n],
      receiptHolds: [50_000_00n],
      disbursementsOut: [-45_000_00n],
    })
    expect(s.status).toBe('to_disburse')
    expect(s.hasVariance).toBe(true)
    expect(s.netDisbursementBalance).toBe(5_000_00n)
  })

  it('treats over-disbursement after full receipt as overDisbursedAmount (not Net Worth advance)', () => {
    const s = summarizeReceivable({
      expectedAmount: 40_000_00n,
      settledAt: null,
      plannedDisbursements: [20_000_00n],
      receiptIncomes: [20_000_00n],
      receiptHolds: [20_000_00n],
      disbursementsOut: [-20_000_00n, -1_000_00n],
    })
    expect(s.netDisbursementBalance).toBe(-1_000_00n)
    expect(s.preDisbursedAdvance).toBe(0n)
    expect(s.overDisbursedAmount).toBe(1_000_00n)

    const nw = receivableNetWorthTotals(
      [
        {
          asset: 'BDT',
          netDisbursementBalance: s.netDisbursementBalance,
          preDisbursedAdvance: s.preDisbursedAdvance,
        },
      ],
      RATES,
    )
    expect(nw.preDisbursedAdvanceBase).toBe(0n)
    expect(nw.unpaidDisbursementPayableBase).toBe(0n)
  })

  it('splits pre-receipt over-disbursement into recoverable advance and over-disbursed excess', () => {
    const s = summarizeReceivable({
      expectedAmount: 60_000_00n,
      settledAt: null,
      plannedDisbursements: [40_000_00n],
      receiptIncomes: [],
      receiptHolds: [],
      disbursementsOut: [-41_000_00n],
    })
    expect(s.netDisbursementBalance).toBe(-41_000_00n)
    expect(s.preDisbursedAdvance).toBe(40_000_00n)
    expect(s.overDisbursedAmount).toBe(1_000_00n)
  })
})

describe('proRataReceiptSplit', () => {
  it('splits partial receipt pro-rata with exact bigint sum', () => {
    const split = proRataReceiptSplit({
      receiptAmount: 60_000_00n,
      expectedAmount: 100_000_00n,
      plannedDisbursement: 50_000_00n,
      alreadyReceived: 0n,
      alreadyHeld: 0n,
    })
    expect(split.incomePart).toBe(30_000_00n)
    expect(split.holdPart).toBe(30_000_00n)
  })

  it('caps holdPart at remainingHoldNeeded on final receipt', () => {
    const split = proRataReceiptSplit({
      receiptAmount: 40_000_00n,
      expectedAmount: 100_000_00n,
      plannedDisbursement: 50_000_00n,
      alreadyReceived: 60_000_00n,
      alreadyHeld: 30_000_00n,
    })
    expect(split.holdPart).toBe(20_000_00n)
    expect(split.incomePart).toBe(20_000_00n)
  })
})

describe('receivableDueState', () => {
  it('computes overdue, due_today, due_soon, and none for settled', () => {
    expect(receivableDueState('2026-11-25T10:00:00+06:00', false, '2026-11-26').state).toBe(
      'overdue',
    )
    expect(receivableDueState('2026-11-26T10:00:00+06:00', false, '2026-11-26').state).toBe(
      'due_today',
    )
    expect(receivableDueState('2026-11-28T10:00:00+06:00', false, '2026-11-26').state).toBe(
      'due_soon',
    )
    expect(receivableDueState('2026-11-25T10:00:00+06:00', true, '2026-11-26').state).toBe('none')
  })
})
