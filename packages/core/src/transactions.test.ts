import { describe, expect, it } from 'vitest'

import {
  canHaveTransactionFee,
  normalizeTags,
  parseOptionalFee,
  signedAmount,
  toBaseAmount,
  transactionFormSchema,
  transferFormSchema,
  type TransactionFormInput,
  type TransferFormInput,
} from './transactions'

describe('signedAmount', () => {
  it('makes expenses negative and income positive', () => {
    expect(signedAmount('expense', 25000n)).toBe(-25000n)
    expect(signedAmount('income', 25000n)).toBe(25000n)
    expect(signedAmount('income', -25000n)).toBe(25000n)
  })
})

describe('toBaseAmount', () => {
  it('leaves BDT as is', () => {
    expect(toBaseAmount(-12345n, 2, null)).toBe(-12345n)
  })

  it('converts USD cents to poisha at the given rate', () => {
    // $10.00 at 122.45 = ৳1,224.50
    expect(toBaseAmount(-1000n, 2, '122.45')).toBe(-122450n)
  })

  it('rounds half away from zero like the server', () => {
    // 0.000001 USDT * 122.5 = 0.0001225 BDT = 0.01225 poisha -> 0
    expect(toBaseAmount(1n, 6, '122.5')).toBe(0n)
    // $0.01 * 122.45 = 122.45 poisha -> 122; -$0.03 * 122.5 = -367.5 poisha -> -368
    expect(toBaseAmount(1n, 2, '122.45')).toBe(122n)
    expect(toBaseAmount(-3n, 2, '122.5')).toBe(-368n)
  })
})

describe('normalizeTags', () => {
  it('trims, collapses spaces and dedupes ignoring case', () => {
    expect(normalizeTags(['  Office ', 'office', 'trip  to  Sylhet', '', ' '])).toEqual([
      'Office',
      'trip to Sylhet',
    ])
  })
})

const valid: TransactionFormInput = {
  kind: 'expense',
  amount: '250',
  fee: '0',
  accountId: '0190f5c2-3b4a-7c1d-8e2f-0a1b2c3d4e5f',
  categoryId: '0190f5c2-3b4a-7c1d-8e2f-0a1b2c3d4e60',
  occurredAt: new Date(Date.now() - 60_000),
  note: '  Lunch  ',
  tags: ['work', 'Work'],
}

describe('transactionFormSchema', () => {
  it('accepts a quick add entry and normalizes it', () => {
    const result = transactionFormSchema.parse(valid)
    expect(result.note).toBe('Lunch')
    expect(result.tags).toEqual(['work'])
  })

  it('accepts seeded category ids, which are not RFC version 4/7', () => {
    const seeded = { ...valid, categoryId: 'c4ca4238-a0b9-2382-0dcc-509a6f75849b' }
    expect(transactionFormSchema.safeParse(seeded).success).toBe(true)
  })

  it('needs a note', () => {
    expect(transactionFormSchema.safeParse({ ...valid, note: '   ' }).success).toBe(false)
  })

  it('needs an amount, account and category', () => {
    expect(transactionFormSchema.safeParse({ ...valid, amount: '' }).success).toBe(false)
    expect(transactionFormSchema.safeParse({ ...valid, amount: 'abc' }).success).toBe(false)
    expect(transactionFormSchema.safeParse({ ...valid, accountId: '' }).success).toBe(false)
    expect(transactionFormSchema.safeParse({ ...valid, categoryId: '' }).success).toBe(false)
  })

  it('rejects future dates beyond the clock skew', () => {
    const future = new Date(Date.now() + 10 * 60_000)
    expect(transactionFormSchema.safeParse({ ...valid, occurredAt: future }).success).toBe(false)
  })

  it('limits tags', () => {
    const many = Array.from({ length: 11 }, (_, i) => `t${i}`)
    expect(transactionFormSchema.safeParse({ ...valid, tags: many }).success).toBe(false)
    expect(transactionFormSchema.safeParse({ ...valid, tags: ['x'.repeat(31)] }).success).toBe(
      false,
    )
  })

  it('validates optional fee inputs', () => {
    expect(transactionFormSchema.safeParse({ ...valid, fee: '' }).success).toBe(true)
    expect(transactionFormSchema.safeParse({ ...valid, fee: '5.50' }).success).toBe(true)
    expect(transactionFormSchema.safeParse({ ...valid, fee: 'abc' }).success).toBe(false)
  })
})

describe('canHaveTransactionFee and parseOptionalFee', () => {
  it('allows fees only on outgoing non-cash entries', () => {
    expect(canHaveTransactionFee('mobile_wallet', true)).toBe(true)
    expect(canHaveTransactionFee('bank', true)).toBe(true)
    expect(canHaveTransactionFee('virtual_card', true)).toBe(true)
    expect(canHaveTransactionFee('cash', true)).toBe(false)
    expect(canHaveTransactionFee('mobile_wallet', false)).toBe(false)
    expect(canHaveTransactionFee(undefined, true)).toBe(false)
  })

  it('parses empty or zero as 0n and validates decimals against scale', () => {
    expect(parseOptionalFee('', 2)).toBe(0n)
    expect(parseOptionalFee('  ', 2)).toBe(0n)
    expect(parseOptionalFee('0', 2)).toBe(0n)
    expect(parseOptionalFee('5', 2)).toBe(500n)
    expect(parseOptionalFee('18.50', 2)).toBe(1850n)
    expect(parseOptionalFee('1,200.5', 2)).toBe(120050n)
    expect(parseOptionalFee('1.234', 2)).toBeNull()
    expect(parseOptionalFee('abc', 2)).toBeNull()
  })
})

const transfer: TransferFormInput = {
  fromAccountId: '0190f5c2-3b4a-7c1d-8e2f-0a1b2c3d4e5f',
  toAccountId: '0190f5c2-3b4a-7c1d-8e2f-0a1b2c3d4e61',
  amount: '1,000',
  receivedAmount: '',
  fee: '18.50',
  occurredAt: new Date(Date.now() - 60_000),
  note: '  ',
}

describe('transferFormSchema', () => {
  it('accepts a transfer with an empty note', () => {
    expect(transferFormSchema.parse(transfer).note).toBe('')
  })

  it('needs two different accounts and an amount', () => {
    expect(
      transferFormSchema.safeParse({ ...transfer, toAccountId: transfer.fromAccountId }).success,
    ).toBe(false)
    expect(transferFormSchema.safeParse({ ...transfer, amount: '' }).success).toBe(false)
    expect(transferFormSchema.safeParse({ ...transfer, fee: 'x' }).success).toBe(false)
  })

  it('rejects future dates beyond the clock skew', () => {
    const future = new Date(Date.now() + 10 * 60_000)
    expect(transferFormSchema.safeParse({ ...transfer, occurredAt: future }).success).toBe(false)
  })
})
