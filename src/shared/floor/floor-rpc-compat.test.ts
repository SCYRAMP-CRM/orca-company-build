import { describe, expect, it } from 'vitest'
import {
  floorListReply,
  floorMethodName,
  floorsFromListResult,
  legacyFloorMethodName
} from './floor-rpc-compat'
import type { Floor } from './floor-types'

const floor: Floor = {
  id: 'p1',
  displayName: 'One',
  badgeColor: '',
  sourceRepoIds: [],
  createdAt: 1,
  updatedAt: 1
}

describe('floor RPC method names', () => {
  it('maps each legacy family to Floor and back', () => {
    const pairs = [
      ['project.list', 'floor.list'],
      ['project.update', 'floor.update'],
      ['project.setHidden', 'floor.setHidden'],
      ['projectGroup.moveProject', 'floorGroup.moveProject'],
      ['projectHostSetup.create', 'floorHostSetup.create']
    ]
    for (const [legacy, canonical] of pairs) {
      expect(floorMethodName(legacy!)).toBe(canonical)
      expect(legacyFloorMethodName(canonical!)).toBe(legacy)
      expect(legacyFloorMethodName(legacy!)).toBe(legacy)
    }
  })

  it('leaves methods of other products alone', () => {
    for (const name of ['github.project.listViews', 'linear.listProjects', 'jira.listProjects']) {
      expect(floorMethodName(name)).toBe(name)
      expect(legacyFloorMethodName(name)).toBe(name)
    }
  })
})

describe('floor list replies', () => {
  it('reads floors from an old reply, a new reply, and one with both', () => {
    expect(floorsFromListResult({ projects: [floor] })).toEqual([floor])
    expect(floorsFromListResult({ floors: [floor] })).toEqual([floor])
    expect(floorsFromListResult(floorListReply([floor]))).toEqual([floor])
    expect(floorsFromListResult(undefined)).toEqual([])
  })

  it('writes both keys so old and new clients read the same rows', () => {
    const reply = floorListReply([floor])
    expect(reply.floors).toBe(reply.projects)
  })
})
