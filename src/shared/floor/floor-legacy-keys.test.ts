import { describe, expect, it } from 'vitest'
import {
  floorKeysFromLegacy,
  FLOOR_TO_LEGACY_KEYS,
  legacyKeysFromFloor,
  LEGACY_TO_FLOOR_KEYS
} from './floor-legacy-keys'

describe('floor legacy key map', () => {
  it('is a one to one map, so it can be undone', () => {
    expect(Object.keys(FLOOR_TO_LEGACY_KEYS)).toHaveLength(Object.keys(LEGACY_TO_FLOOR_KEYS).length)
    for (const [legacy, floor] of Object.entries(LEGACY_TO_FLOOR_KEYS)) {
      expect(FLOOR_TO_LEGACY_KEYS[floor]).toBe(legacy)
    }
  })

  it('does not map the ambiguous bare names', () => {
    expect(LEGACY_TO_FLOOR_KEYS).not.toHaveProperty('project')
    expect(LEGACY_TO_FLOOR_KEYS).not.toHaveProperty('projects')
  })

  it('renames nested keys in both directions and returns the original after a round trip', () => {
    const legacy = {
      repos: [{ id: 'r1', projectGroupId: 'g1', projectGroupOrder: 2 }],
      setups: [{ id: 's1', projectId: 'p1', projectHostSetupId: 'h1' }],
      projectGroups: [{ id: 'g1' }],
      note: 'projectId stays text'
    }
    const floor = floorKeysFromLegacy(legacy)
    expect(floor).toEqual({
      repos: [{ id: 'r1', floorGroupId: 'g1', floorGroupOrder: 2 }],
      setups: [{ id: 's1', floorId: 'p1', floorHostSetupId: 'h1' }],
      floorGroups: [{ id: 'g1' }],
      note: 'projectId stays text'
    })
    expect(legacyKeysFromFloor(floor)).toEqual(legacy)
  })

  it('leaves third party payload fields alone', () => {
    const linear = {
      issue: { project: { id: 'lin-1' }, projects: [{ id: 'x' }] },
      githubProjects: []
    }
    expect(floorKeysFromLegacy(linear)).toEqual(linear)
  })

  it('accepts a record that carries both spellings when they agree and refuses when they differ', () => {
    expect(floorKeysFromLegacy({ projectId: 'a', floorId: 'a' })).toEqual({ floorId: 'a' })
    expect(() => floorKeysFromLegacy({ projectId: 'a', floorId: 'b' })).toThrow(/different values/)
  })

  it('does not mutate its input and keeps non-plain values', () => {
    const date = new Date(0)
    const input = { projectId: 'a', at: date }
    const out = floorKeysFromLegacy(input)
    expect(input).toEqual({ projectId: 'a', at: date })
    if (!out || typeof out !== 'object' || !('at' in out)) {
      throw new Error('Missing date in converted record')
    }
    expect(out.at).toBe(date)
  })
})
