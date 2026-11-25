import { describe, expect, it } from 'vitest'

import { dayKey } from './month'
import { computeEqualSplit, defaultSplitDueDate, validateCustomSplit } from './splits'

describe('computeEqualSplit', () => {
  it('splits evenly when divisible', () => {
    const res = computeEqualSplit(10_000_00n, 5)
    expect(res.myShare).toBe(2_000_00n)
    expect(res.perFriend).toBe(2_000_00n)
  })

  it('assigns indivisible remainder poisha to myShare', () => {
    const res = computeEqualSplit(10_000_00n, 3)
    expect(res.perFriend).toBe(3_333_33n)
    expect(res.myShare).toBe(3_333_34n)
    expect(res.myShare + res.perFriend * 2n).toBe(10_000_00n)
  })
})

describe('validateCustomSplit', () => {
  it('accepts valid custom split including 0 myShare', () => {
    const res = validateCustomSplit(10_000_00n, 0n, [5_000_00n, 5_000_00n])
    expect(res.valid).toBe(true)
    expect(res.diff).toBe(0n)
  })

  it('rejects mismatched custom split', () => {
    const res = validateCustomSplit(10_000_00n, 2_000_00n, [3_000_00n, 3_000_00n])
    expect(res.valid).toBe(false)
    expect(res.diff).toBe(2_000_00n)
  })
})

describe('defaultSplitDueDate', () => {
  it('defaults to +7 Dhaka days', () => {
    const occurred = new Date('2026-11-26T15:00:00+06:00')
    const due = defaultSplitDueDate(occurred)
    expect(dayKey(due)).toBe('2026-12-03')
  })
})
