import { describe, expect, it } from 'vitest'

import { uuidv7 } from './uuid'

const ZEROS = new Uint8Array(10)
const ONES = new Uint8Array(10).fill(0xff)

describe('uuidv7', () => {
  it('encodes the timestamp, version and variant', () => {
    const id = uuidv7(ZEROS, 0x0190_0000_0001)
    expect(id).toBe('01900000-0001-7000-8000-000000000000')
    expect(uuidv7(ONES, 0)).toBe('00000000-0000-7fff-bfff-ffffffffffff')
  })

  it('sorts by creation time', () => {
    const earlier = uuidv7(ONES, Date.parse('2026-10-29T00:00:00Z'))
    const later = uuidv7(ZEROS, Date.parse('2026-10-29T00:00:00.001Z'))
    expect(earlier < later).toBe(true)
  })

  it('needs enough random bytes', () => {
    expect(() => uuidv7(new Uint8Array(4))).toThrow()
  })
})
