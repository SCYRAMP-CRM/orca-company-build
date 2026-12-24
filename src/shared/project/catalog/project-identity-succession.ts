import type { Floor } from '../project-types'

export type FloorIdentitySuccession = {
  /** Projected projects with user-set state carried forward from their predecessor row. */
  projects: readonly Floor[]
  /** Predecessor project id -> surviving project id, for rows whose identity key changed. */
  remappedProjectIds: ReadonlyMap<string, string>
}

function carryUserState(projected: Floor, previous: Floor): Floor {
  const hasUserState =
    previous.localWindowsRuntimePreference !== undefined ||
    previous.shortCode !== undefined ||
    previous.isStandalone !== undefined ||
    previous.members !== undefined ||
    previous.config !== undefined ||
    previous.cloudTarget !== undefined ||
    previous.configUpdatedAt !== undefined
  if (!hasUserState) {
    return projected
  }
  return {
    ...projected,
    ...(previous.localWindowsRuntimePreference !== undefined
      ? { localWindowsRuntimePreference: previous.localWindowsRuntimePreference }
      : {}),
    ...(previous.shortCode !== undefined ? { shortCode: previous.shortCode } : {}),
    ...(previous.isStandalone !== undefined ? { isStandalone: previous.isStandalone } : {}),
    ...(previous.members !== undefined ? { members: previous.members } : {}),
    ...(previous.config !== undefined ? { config: previous.config } : {}),
    ...(previous.cloudTarget !== undefined ? { cloudTarget: previous.cloudTarget } : {}),
    ...(previous.configUpdatedAt !== undefined
      ? { configUpdatedAt: previous.configUpdatedAt }
      : {}),
    updatedAt: Math.max(projected.updatedAt, previous.updatedAt)
  }
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

/** Carry user state/references through repo→git→github identity promotion and re-probes, preserving preferences without ghost rows.
 * Choose predecessors by shared source repos, newest updatedAt, then lowest prior/new IDs. Claim each prior once:
 * never merge distinct preferences; unmatched rows retain their own identity. */
export function carryFloorStateThroughIdentityChange(
  projectedProjects: readonly Floor[],
  previousFloors: readonly Floor[]
): FloorIdentitySuccession {
  const previousById = new Map(previousFloors.map((floor) => [floor.id, floor]))
  const projectedIds = new Set(projectedProjects.map((floor) => floor.id))
  // Why: a prior row that still exists under its own id is live, not a predecessor.
  const orphanedPrevious = previousFloors.filter((floor) => !projectedIds.has(floor.id))
  const unmatched = projectedProjects.filter((floor) => !previousById.has(floor.id))
  const previousIndicesByRepo = new Map<string, number[]>()
  if (unmatched.length > 0) {
    orphanedPrevious.forEach((previous, index) => {
      for (const repoId of previous.sourceRepoIds) {
        const indices = previousIndicesByRepo.get(repoId)
        if (indices) {
          indices.push(index)
        } else {
          previousIndicesByRepo.set(repoId, [index])
        }
      }
    })
  }
  const candidates = unmatched.flatMap((floor) => {
    const overlaps = new Map<number, number>()
    for (const repoId of new Set(floor.sourceRepoIds)) {
      for (const index of previousIndicesByRepo.get(repoId) ?? []) {
        overlaps.set(index, (overlaps.get(index) ?? 0) + 1)
      }
    }
    // Preserve input order when the candidate comparator ties on legacy duplicate IDs.
    return [...overlaps]
      .sort(([left], [right]) => left - right)
      .map(([index, shared]) => ({
        project: floor,
        previous: orphanedPrevious[index],
        shared
      }))
  })
  candidates.sort(
    (left, right) =>
      right.shared - left.shared ||
      right.previous.updatedAt - left.previous.updatedAt ||
      compareStrings(left.previous.id, right.previous.id) ||
      compareStrings(left.project.id, right.project.id)
  )
  const claimedPreviousIds = new Set<string>()
  const predecessorByFloorId = new Map<string, Floor>()
  for (const candidate of candidates) {
    if (
      claimedPreviousIds.has(candidate.previous.id) ||
      predecessorByFloorId.has(candidate.project.id)
    ) {
      continue
    }
    claimedPreviousIds.add(candidate.previous.id)
    predecessorByFloorId.set(candidate.project.id, candidate.previous)
  }
  const remappedFloorIds = new Map<string, string>()
  const floors = projectedProjects.map((floor) => {
    const exact = previousById.get(floor.id)
    if (exact) {
      return carryUserState(floor, exact)
    }
    const predecessor = predecessorByFloorId.get(floor.id)
    if (!predecessor) {
      return floor
    }
    remappedFloorIds.set(predecessor.id, floor.id)
    return carryUserState(floor, predecessor)
  })
  return { projects: floors, remappedProjectIds: remappedFloorIds }
}
