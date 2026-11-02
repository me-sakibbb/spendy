import { describe, expect, it } from 'vitest'

import { moveId } from './order'

describe('moveId', () => {
  const ids = ['a', 'b', 'c']

  it('swaps with the neighbour', () => {
    expect(moveId(ids, 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(moveId(ids, 'b', 1)).toEqual(['a', 'c', 'b'])
  })

  it('returns null at either end or for an unknown id', () => {
    expect(moveId(ids, 'a', -1)).toBeNull()
    expect(moveId(ids, 'c', 1)).toBeNull()
    expect(moveId(ids, 'x', 1)).toBeNull()
  })

  it('leaves the input untouched', () => {
    moveId(ids, 'a', 1)
    expect(ids).toEqual(['a', 'b', 'c'])
  })
})
