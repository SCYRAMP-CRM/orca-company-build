import { getFloorIdentityKey } from '../host-setup/project-host-setup-projection'
import type { Repo } from '../../repository/repo-types'

/** Fetched repos that name no group take the group another host's copy of the same project has. */
export function applyInheritedFloorGroups(
  previous: readonly Repo[],
  fetched: readonly Repo[]
): Repo[] {
  const floorGroupIdByFloor = new Map<string, string | null>()
  for (const repo of previous) {
    const floorGroupId =
      repo.projectGroupId === undefined ? undefined : (repo.projectGroupId ?? null)
    if (floorGroupId === undefined) {
      continue
    }
    const floorId = getFloorIdentityKey(repo)
    if (floorId.startsWith('repo:')) {
      continue
    }
    if (!floorGroupIdByFloor.has(floorId)) {
      floorGroupIdByFloor.set(floorId, floorGroupId)
    }
  }
  if (floorGroupIdByFloor.size === 0) {
    return [...fetched]
  }
  return fetched.map((repo) => {
    if (repo.projectGroupId !== undefined) {
      return repo
    }
    const inheritedFloorGroupId = floorGroupIdByFloor.get(getFloorIdentityKey(repo))
    if (inheritedFloorGroupId === undefined) {
      return repo
    }
    // Why: project groups are a local affordance; runtime copies of the same canonical project should appear in the user's existing group.
    return { ...repo, projectGroupId: inheritedFloorGroupId }
  })
}
