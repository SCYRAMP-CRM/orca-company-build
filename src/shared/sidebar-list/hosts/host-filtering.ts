import {
  ALL_EXECUTION_HOSTS_SCOPE,
  getWorktreeExecutionHostId,
  normalizeExecutionHostId,
  toSshExecutionHostId,
  type ExecutionHostId,
  type ExecutionHostScope
} from '../../execution-host/execution-host'
import type { FolderWorkspace } from '../../folder-workspaces/folder-workspace-types'
import type { FloorGroup } from '../../project/groups/project-group-types'
import type { Repo } from '../../repository/repo-types'
import type { HostSectionOption } from './host-section-rows'

/** null means "no host filter" — every host is visible. */
export function getVisibleSidebarHostIds(
  visibleWorkspaceHostIds: readonly ExecutionHostId[] | null | undefined,
  workspaceHostScope: ExecutionHostScope
): readonly ExecutionHostId[] | null {
  return (
    visibleWorkspaceHostIds ??
    (workspaceHostScope === ALL_EXECUTION_HOSTS_SCOPE ? null : [workspaceHostScope])
  )
}

export function getVisibleSidebarHostIdSet(
  visibleWorkspaceHostIds: readonly ExecutionHostId[] | null | undefined,
  workspaceHostScope: ExecutionHostScope
): Set<ExecutionHostId> | null {
  const visibleHostIds = getVisibleSidebarHostIds(visibleWorkspaceHostIds, workspaceHostScope)
  return visibleHostIds ? new Set<ExecutionHostId>(visibleHostIds) : null
}

/** False when addHostSectionRows cannot split rows by host: one host in view, or only one known. */
export function mayDrawHostSections(args: {
  hostOptions: readonly HostSectionOption[]
  workspaceHostScope: ExecutionHostScope
  visibleWorkspaceHostIds?: readonly ExecutionHostId[] | null
}): boolean {
  const visibleHostIds = getVisibleSidebarHostIds(
    args.visibleWorkspaceHostIds,
    args.workspaceHostScope
  )
  return (!visibleHostIds || visibleHostIds.length > 1) && args.hostOptions.length > 1
}

// Use identical host filtering for visible cards and Cmd+1–9 numbering.
export function filterFloorGroupsForVisibleHosts(
  floorGroups: readonly FloorGroup[],
  visibleHostIdSet: ReadonlySet<ExecutionHostId> | null,
  defaultHostId: ExecutionHostId
): readonly FloorGroup[] {
  if (!visibleHostIdSet) {
    return floorGroups
  }
  return floorGroups.filter((group) =>
    visibleHostIdSet.has(getFloorGroupExecutionHostIdForRows(group, defaultHostId))
  )
}

export function filterReposForVisibleHosts(
  repos: readonly Repo[],
  visibleHostIdSet: ReadonlySet<ExecutionHostId> | null,
  defaultHostId: ExecutionHostId
): readonly Repo[] {
  return visibleHostIdSet
    ? repos.filter((repo) =>
        visibleHostIdSet.has(getWorktreeExecutionHostId({}, repo, defaultHostId))
      )
    : repos
}

export function filterFolderWorkspacesForVisibleHosts(
  folderWorkspaces: readonly FolderWorkspace[],
  floorGroups: readonly FloorGroup[],
  visibleHostIdSet: ReadonlySet<ExecutionHostId> | null,
  defaultHostId: ExecutionHostId
): readonly FolderWorkspace[] {
  if (!visibleHostIdSet) {
    return folderWorkspaces
  }
  const floorGroupById = new Map(floorGroups.map((group) => [group.id, group]))
  return folderWorkspaces.filter((folderWorkspace) =>
    visibleHostIdSet.has(
      getFolderWorkspaceExecutionHostIdForRows({
        folderWorkspace,
        projectGroup: floorGroupById.get(folderWorkspace.projectGroupId),
        defaultHostId
      })
    )
  )
}

export function getFloorGroupExecutionHostIdForRows(
  group: Pick<FloorGroup, 'connectionId' | 'executionHostId'>,
  defaultHostId: ExecutionHostId
): ExecutionHostId {
  const executionHostId = normalizeExecutionHostId(group.executionHostId)
  if (executionHostId) {
    return executionHostId
  }
  return group.connectionId ? toSshExecutionHostId(group.connectionId) : defaultHostId
}

export function getFolderWorkspaceExecutionHostIdForRows({
  folderWorkspace,
  projectGroup,
  defaultHostId
}: {
  folderWorkspace: Pick<FolderWorkspace, 'connectionId' | 'executionHostId'>
  projectGroup: Pick<FloorGroup, 'connectionId' | 'executionHostId'> | undefined
  defaultHostId: ExecutionHostId
}): ExecutionHostId {
  const explicitFolderHostId = normalizeExecutionHostId(folderWorkspace.executionHostId)
  if (explicitFolderHostId) {
    return explicitFolderHostId
  }
  if (projectGroup) {
    const explicitFloorGroupHostId = normalizeExecutionHostId(projectGroup.executionHostId)
    if (explicitFloorGroupHostId) {
      return explicitFloorGroupHostId
    }
    const floorGroupHostId = getFloorGroupExecutionHostIdForRows(projectGroup, defaultHostId)
    if (floorGroupHostId !== defaultHostId || !folderWorkspace.connectionId) {
      return floorGroupHostId
    }
  }
  return folderWorkspace.connectionId
    ? toSshExecutionHostId(folderWorkspace.connectionId)
    : defaultHostId
}

/** Preserve the public names consumed by existing mobile builds. */
export { filterFloorGroupsForVisibleHosts as filterProjectGroupsForVisibleHosts }
