import { describe, expect, it } from 'vitest'
import { requireFloorId, resolveFloorId, withBothFloorIdKeys } from './floor-alias'

describe('resolveFloorId', () => {
  it('reads either spelling and returns the same id', () => {
    expect(resolveFloorId({ floorId: 'a1' })).toBe('a1')
    expect(resolveFloorId({ projectId: 'a1' })).toBe('a1')
    expect(resolveFloorId({ floorId: 'a1', projectId: 'a1' })).toBe('a1')
  })

  it('returns null when no id is given', () => {
    expect(resolveFloorId({})).toBeNull()
    expect(resolveFloorId({ floorId: ' ', projectId: null })).toBeNull()
  })

  it('refuses two different ids rather than choosing one', () => {
    expect(() => resolveFloorId({ floorId: 'a1', projectId: 'b2' })).toThrow(/different floors/)
  })

  it('never reads a name as an id: the id is returned byte for byte', () => {
    expect(resolveFloorId({ projectId: 'Floor One' })).toBe('Floor One')
  })
})

describe('requireFloorId and withBothFloorIdKeys', () => {
  it('requires an id', () => {
    expect(() => requireFloorId({})).toThrow(/Missing floor id/)
  })

  it('fills both spellings so an old or new reader finds the id', () => {
    expect(withBothFloorIdKeys({ projectId: 'a1', extra: 1 })).toEqual({
      projectId: 'a1',
      floorId: 'a1',
      extra: 1
    })
  })
})
