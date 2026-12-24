import { describe, expect, it, vi } from 'vitest'
import { createFloorGroupNameLookup, type MemorySnapshotStore } from './memory-snapshot-buckets'

describe('createProjectGroupNameLookup', () => {
  it('reads one group by id instead of sorting every group each sample', () => {
    const getFloorGroup = vi.fn((id: string) =>
      id === 'group-a' ? { id: 'group-a', name: 'Bots' } : undefined
    )
    const getFloorGroups = vi.fn(() => [])
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the lookup reads only the store members stubbed here.
    const store = {
      getRepo: () => undefined,
      getWorktreeMeta: () => undefined,
      getProjectGroup: getFloorGroup,
      getProjectGroups: getFloorGroups
    } as unknown as MemorySnapshotStore
    const floorGroupName = createFloorGroupNameLookup(store)

    expect([floorGroupName('group-a'), floorGroupName('group-a')]).toEqual(['Bots', 'Bots'])
    expect(getFloorGroup).toHaveBeenCalledTimes(1)
    expect(getFloorGroups).not.toHaveBeenCalled()
  })
})
