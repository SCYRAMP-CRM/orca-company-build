import { isPathInsideOrEqual } from '../file-access/cross-platform-path'
import {
  getConnectionExecutionHostId,
  getRepoExecutionHostId,
  normalizeExecutionHostId,
  type ExecutionHostId
} from '../execution-host/execution-host'
import { getFloorGroupSubtreeIds } from '../project/groups/project-groups'
import { isGitRepoKind } from '../repository/repo-kind'

import type { FloorGroup } from '../project/groups/project-group-types'
import type { Repo } from '../repository/repo-types'

const EMPTY_REPOS: Repo[] = []

function getFloorGroupExecutionHostId(floorGroup: FloorGroup): ExecutionHostId {
  const executionHostId = normalizeExecutionHostId(floorGroup.executionHostId)
  if (executionHostId) {
    return executionHostId
  }
  return getConnectionExecutionHostId(floorGroup.connectionId)
}

export function getFolderSourceRepos(
  repos: readonly Repo[],
  floorGroups: readonly FloorGroup[],
  floorGroup: FloorGroup | null
): Repo[] {
  if (!floorGroup?.parentPath) {
    return EMPTY_REPOS
  }
  const folderPath = floorGroup.parentPath
  const groupIds = getFloorGroupSubtreeIds(floorGroups, floorGroup.id)
  const floorGroupHostId = getFloorGroupExecutionHostId(floorGroup)
  return repos.filter(
    (repo) =>
      isGitRepoKind(repo) &&
      getRepoExecutionHostId(repo) === floorGroupHostId &&
      ((typeof repo.projectGroupId === 'string' && groupIds.has(repo.projectGroupId)) ||
        isPathInsideOrEqual(folderPath, repo.path))
  )
}
