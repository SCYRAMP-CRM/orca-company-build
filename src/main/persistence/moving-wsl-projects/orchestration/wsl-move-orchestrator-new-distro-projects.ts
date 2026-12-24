/**
 * R38: the moved projects a replaced distro's host could not re-take, as the record keeps them.
 * The user's Remove (no folder) and Add on host (folder there) outlive a later Move's recompute.
 */
import type {
  WslMoveNewDistroFloor,
  WslMoveOrchestratorRecord
} from '../../../../shared/wsl-move/wsl-move-orchestrator-types'

export const wslMoveNewDistroFloorKey = (floor: Pick<WslMoveNewDistroFloor, 'kind' | 'id'>) =>
  `${floor.kind}:${floor.id}`

/** The projects a Move left, in place of those named before; the user's removals and adds stay. */
export function withWslMoveNewDistroFloors(
  record: WslMoveOrchestratorRecord,
  left: readonly WslMoveNewDistroFloor[]
): WslMoveOrchestratorRecord {
  const { newDistroProjects: previous, ...rest } = record
  const before = new Map(
    (previous?.projects ?? []).map((floor) => [wslMoveNewDistroFloorKey(floor), floor])
  )
  const floors = left.map((floor): WslMoveNewDistroFloor => {
    const earlier = before.get(wslMoveNewDistroFloorKey(floor))
    return {
      ...floor,
      ...(earlier?.removed ? { removed: true } : {}),
      ...(earlier?.added ? { added: true } : {})
    }
  })
  return floors.length > 0 ? { ...rest, newDistroProjects: { projects: floors } } : rest
}

/** Remove (every missing one) or Add on host (the named present ones); unchanged when nothing is. */
export function applyWslMoveNewDistroFloorsAction(
  record: WslMoveOrchestratorRecord,
  action: 'remove-not-found' | 'added-on-host',
  keys: readonly string[],
  now: number
): WslMoveOrchestratorRecord {
  const floors = record.newDistroProjects?.projects ?? []
  const added = new Set(keys)
  let changed = false
  const next = floors.map((floor): WslMoveNewDistroFloor => {
    if (action === 'remove-not-found' && floor.folder === 'missing' && !floor.removed) {
      changed = true
      return { ...floor, removed: true }
    }
    if (
      action === 'added-on-host' &&
      floor.folder === 'present' &&
      !floor.added &&
      added.has(wslMoveNewDistroFloorKey(floor))
    ) {
      changed = true
      return { ...floor, added: true }
    }
    return floor
  })
  return changed ? { ...record, newDistroProjects: { projects: next }, updatedAt: now } : record
}
