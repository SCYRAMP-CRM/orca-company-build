import type { FloorGroup } from '../../project/groups/project-group-types'
import type { Repo } from '../../repository/repo-types'
import {
  getRepoExecutionHostId,
  normalizeExecutionHostId
} from '../../execution-host/execution-host'

export type WorkspaceHookOwner = Pick<
  Repo,
  'id' | 'path' | 'displayName' | 'kind' | 'hookSettings' | 'connectionId' | 'executionHostId'
>

export function projectGroupHookOwner(group: FloorGroup): WorkspaceHookOwner | null {
  return group.parentPath
    ? {
        id: projectGroupHookTrustKey(group),
        path: group.parentPath,
        displayName: group.name,
        kind: 'folder',
        hookSettings: group.hookSettings,
        connectionId: group.connectionId,
        executionHostId: getRepoExecutionHostId(group)
      }
    : null
}

const GROUP_HOOK_PREFIX = 'group-hooks:'

export function projectGroupHookTrustKey(
  group: Pick<FloorGroup, 'id'> & Partial<Pick<FloorGroup, 'executionHostId' | 'connectionId'>>
): string {
  return `${GROUP_HOOK_PREFIX}${JSON.stringify([getRepoExecutionHostId(group), group.id])}`
}

export function isFloorGroupHookTrustKey(key: string): boolean {
  return key.startsWith(GROUP_HOOK_PREFIX)
}

export function projectGroupHookTrustHost(
  key: string
): ReturnType<typeof normalizeExecutionHostId> {
  if (!isFloorGroupHookTrustKey(key)) {
    return null
  }
  try {
    const identity: unknown = JSON.parse(key.slice(GROUP_HOOK_PREFIX.length))
    return Array.isArray(identity) &&
      typeof identity[0] === 'string' &&
      typeof identity[1] === 'string'
      ? normalizeExecutionHostId(identity[0])
      : null
  } catch {
    return null
  }
}
