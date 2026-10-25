import { describe, expect, it } from 'vitest'

import { initials } from './profile'

describe('initials', () => {
  it('takes the first and last word', () => {
    expect(initials('Sakib Ul Hasan')).toBe('SH')
    expect(initials('  rafi ')).toBe('R')
  })

  it('falls back when there is no name', () => {
    expect(initials('')).toBe('?')
    expect(initials(null)).toBe('?')
  })
})
