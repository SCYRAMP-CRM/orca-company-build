import type { FloorGroup } from '../../../../shared/project/groups/project-group-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import { getFloorGroupSubtreeIds } from '../../../../shared/project/groups/project-groups'
import {
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { catalogOwnsHost } from './project-group-owner-routing'

export type FloorGroupRemovalFloor = { id: string; hostId: ExecutionHostId }

export type FloorGroupRemovalTargets = {
  groupExists: boolean
  deletedGroupIds: Set<string>
  floorIds: string[]
  // Why: ids repeat across hosts and membership is per row, so removal must target the exact member rows.
  projects: FloorGroupRemovalFloor[]
}

export function selectFloorGroupRemovalTargets(
  floorGroups: readonly FloorGroup[],
  repos: readonly Repo[],
  groupId: string,
  // Why: ids repeat across hosts; without an owner host the caller would target another host's rows.
  hostId?: ExecutionHostId | null
): FloorGroupRemovalTargets {
  const ownsRowHost = (rowHostId: string): boolean =>
    hostId ? catalogOwnsHost(hostId, rowHostId) : true
  const ownerGroups = hostId
    ? floorGroups.filter((group) => ownsRowHost(getRepoExecutionHostId(group)))
    : floorGroups
  const groupExists = ownerGroups.some((group) => group.id === groupId)
  if (!groupExists) {
    return {
      groupExists: false,
      deletedGroupIds: new Set(),
      floorIds: [],
      projects: []
    }
  }

  const deletedGroupIds = getFloorGroupSubtreeIds(ownerGroups, groupId)
  const floorIds: string[] = []
  const floors: FloorGroupRemovalFloor[] = []
  for (const repo of repos) {
    const repoHostId = getRepoExecutionHostId(repo)
    if (
      repo.projectGroupId &&
      deletedGroupIds.has(repo.projectGroupId) &&
      ownsRowHost(repoHostId)
    ) {
      floorIds.push(repo.id)
      floors.push({ id: repo.id, hostId: repoHostId })
    }
  }

  return {
    groupExists: true,
    deletedGroupIds,
    floorIds,
    projects: floors
  }
}
