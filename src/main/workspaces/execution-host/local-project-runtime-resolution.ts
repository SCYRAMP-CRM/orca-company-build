import type { Store } from '../../persistence/loading-store/store'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { Floor } from '../../../shared/project/project-types'
import type { Repo } from '../../../shared/repository/repo-types'
import type { FolderWorkspace } from '../../../shared/folder-workspaces/folder-workspace-types'
import type { FloorGroup } from '../../../shared/project/groups/project-group-types'
import {
  findLocalFolderWorkspaceRuntimeRepo,
  resolveQualifiedFolderWorkspace
} from '../../../shared/folder-workspaces/folder-workspace-execution-host'
import { parseWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import type { TerminalWorkspaceLaunchScope } from '../../runtime/orchestration/terminal-authority/structured-sessions/runtime-legacy-worker-terminal-recovery-types'
import { getWorkspaceRuntimePreference } from '../../../shared/execution-host/project-runtime-preference'
import type { FloorExecutionRuntimeResolution } from '../../../shared/execution-host/project-execution-runtime'
import {
  resolveLocalMultiRepoFolderRuntime,
  resolveLocalFloorRuntime
} from './local-folder-runtime'
import { getRepoIdFromWorktreeId } from '../../../shared/worktree/id'
import { floorMatchesRepo } from '../../../shared/project/project-repo-match'
import type { LocalWindowsTerminalRuntimeOptions } from '../../../shared/shell/launch/local-windows-terminal-runtime'
import { resolveLocalPtyOptions, type LocalPtySettings } from './local-project-runtime-pty-options'

import {
  getConnectionExecutionHostId,
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../shared/execution-host/execution-host'

// Structural typing lets narrowed runtime stores use the same resolution as workspace creation.
export type FloorRuntimeResolutionStore = {
  getProjects?: Store['getProjects']
  getRepo?: Store['getRepo']
  getSettings?: () => Partial<
    Pick<
      GlobalSettings,
      | 'localWindowsRuntimeDefault'
      | 'experimentalWslHosts'
      | 'agentCmdOverrides'
      | 'wslDriveLegacyGitRepoIds'
    >
  >
}

type ResolvableStore = FloorRuntimeResolutionStore & {
  getProjects: NonNullable<FloorRuntimeResolutionStore['getProjects']>
  getSettings: NonNullable<FloorRuntimeResolutionStore['getSettings']>
}

function canResolveFloorRuntimeForRepo(
  store: FloorRuntimeResolutionStore
): store is ResolvableStore {
  return typeof store.getProjects === 'function' && typeof store.getSettings === 'function'
}

function canResolveFloorRuntimeForWorktreeId(
  store: FloorRuntimeResolutionStore
): store is ResolvableStore & { getRepo: NonNullable<FloorRuntimeResolutionStore['getRepo']> } {
  return canResolveFloorRuntimeForRepo(store) && typeof store.getRepo === 'function'
}

/** One local project's runtime, from the current WSL discovery caches. */
export function resolveLocalFloorRuntimeForFloor(
  store: FloorRuntimeResolutionStore,
  floor: Pick<Floor, 'id' | 'localWindowsRuntimePreference'>
): FloorExecutionRuntimeResolution | undefined {
  return canResolveFloorRuntimeForRepo(store) ? resolveLocalFloorRuntime(store, floor) : undefined
}

export function resolveLocalFloorRuntimeForRepo(
  store: FloorRuntimeResolutionStore,
  repo: Repo
): FloorExecutionRuntimeResolution | undefined {
  if (
    getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID ||
    !canResolveFloorRuntimeForRepo(store)
  ) {
    return undefined
  }
  const floor = store.getProjects().find((entry) => entry.sourceRepoIds.includes(repo.id))
  if (!floor) {
    return undefined
  }
  return resolveLocalFloorRuntime(store, floor)
}

/** Match renderer precedence: project preference, WSL-share distro, then global default. */
export function resolveLocalWorkspaceRuntime(
  store: FloorRuntimeResolutionStore,
  repo: Repo,
  workspacePath: string | null | undefined
): FloorExecutionRuntimeResolution | undefined {
  if (
    getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID ||
    !canResolveFloorRuntimeForRepo(store)
  ) {
    return undefined
  }
  const floor = store.getProjects().find((entry) => floorMatchesRepo(entry, repo.id))
  const preference = getWorkspaceRuntimePreference(
    floor?.localWindowsRuntimePreference,
    workspacePath
  )
  // WSL-share paths supply their distro; ignore potentially stale discovery caches for inferred preferences.
  return resolveLocalFloorRuntime(
    store,
    { id: floor?.id ?? repo.id, localWindowsRuntimePreference: preference },
    undefined,
    Boolean(floor?.localWindowsRuntimePreference) || preference.kind !== 'wsl'
  )
}

export type LaunchScopeRuntimeStore = FloorRuntimeResolutionStore & {
  getRepos?: () => Repo[]
  getFolderWorkspaces?: () => FolderWorkspace[]
  getProjectGroups?: () => FloorGroup[]
  getWorkspaceSession?: Store['getWorkspaceSession']
}

export function resolvePlainTerminalWorkspace(
  store: LaunchScopeRuntimeStore | undefined,
  worktreeId: string | undefined,
  connectionId?: string | null,
  acquired?: TerminalWorkspaceLaunchScope
): TerminalWorkspaceLaunchScope | undefined {
  if (acquired) {
    return acquired
  }
  const scope = worktreeId ? parseWorkspaceKey(worktreeId) : null
  if (!worktreeId || !store?.getFolderWorkspaces || scope?.type !== 'folder') {
    return undefined
  }
  const selected = resolveQualifiedFolderWorkspace(
    {
      folderWorkspaces: store.getFolderWorkspaces(),
      projectGroups: store.getProjectGroups?.() ?? [],
      repos: store.getRepos?.() ?? []
    },
    scope.folderWorkspaceId,
    getConnectionExecutionHostId(connectionId),
    (kind) =>
      new Error(
        kind === 'missing'
          ? 'folder_workspace_path_scope_not_found'
          : 'folder_workspace_host_ambiguous'
      )
  )
  return {
    id: worktreeId,
    path: selected.workspace.folderPath,
    connectionId: selected.connectionId,
    repo: null,
    folderWorkspace: {
      ...selected.workspace,
      executionHostId: selected.hostId,
      connectionId: selected.connectionId
    }
  }
}

export function resolvePlainTerminalFloorRuntime(
  store: LaunchScopeRuntimeStore | undefined,
  worktreeId: string | undefined,
  workspace?: TerminalWorkspaceLaunchScope,
  tabId?: string,
  connectionId?: string | null
): FloorExecutionRuntimeResolution | undefined {
  if (!store) {
    return undefined
  }
  const session =
    !(connectionId ?? workspace?.connectionId) && tabId
      ? store.getWorkspaceSession?.(LOCAL_EXECUTION_HOST_ID)
      : undefined
  if (
    worktreeId &&
    session?.tabsByWorktree[worktreeId]?.some((tab) => tab.id === tabId && tab.forceHostRuntime)
  ) {
    return undefined
  }
  return workspace?.folderWorkspace
    ? resolveLocalLaunchScopeRuntime(store, workspace)
    : resolveLocalFloorRuntimeForWorktreeId(store, worktreeId)
}

/** Remote scopes resolve their runtime on their own host. */
export function resolveLocalLaunchScopeRuntime(
  store: LaunchScopeRuntimeStore,
  scope: {
    id: string
    path: string
    connectionId: string | null
    repo: Repo | null
    folderWorkspace: FolderWorkspace | null
  }
): FloorExecutionRuntimeResolution | undefined {
  if (scope.connectionId) {
    return undefined
  }
  const repo =
    scope.repo ??
    (scope.folderWorkspace
      ? findLocalFolderWorkspaceRuntimeRepo(
          {
            folderWorkspaces: store.getFolderWorkspaces?.() ?? [],
            projectGroups: store.getProjectGroups?.() ?? [],
            repos: store.getRepos?.() ?? []
          },
          scope.folderWorkspace.id,
          scope.folderWorkspace
        )
      : undefined)
  if (repo) {
    return resolveLocalWorkspaceRuntime(store, repo, scope.path)
  }
  return scope.folderWorkspace
    ? resolveLocalMultiRepoFolderRuntime(store, scope.folderWorkspace.id, scope.folderWorkspace)
    : undefined
}

export function resolveLocalFloorRuntimesForRepos(
  store: FloorRuntimeResolutionStore,
  repos: readonly Repo[]
): ReadonlyMap<string, FloorExecutionRuntimeResolution> {
  const runtimeByRepoId = new Map<string, FloorExecutionRuntimeResolution>()
  if (!canResolveFloorRuntimeForRepo(store)) {
    return runtimeByRepoId
  }
  const requestedRepoIds = new Set(
    repos
      .filter((repo) => getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID)
      .map((repo) => repo.id)
  )
  if (requestedRepoIds.size === 0) {
    return runtimeByRepoId
  }
  const settings = store.getSettings()
  for (const floor of store.getProjects()) {
    const matchingRepoIds = floor.sourceRepoIds.filter(
      (repoId) => requestedRepoIds.has(repoId) && !runtimeByRepoId.has(repoId)
    )
    if (matchingRepoIds.length === 0) {
      continue
    }
    // Resolve once per project to avoid repeated settings scans during mobile polls.
    const runtime = resolveLocalFloorRuntime(store, floor, settings)
    for (const repoId of matchingRepoIds) {
      runtimeByRepoId.set(repoId, runtime)
    }
  }
  return runtimeByRepoId
}

export function resolveLocalFloorRuntimeForWorktreeId(
  store: FloorRuntimeResolutionStore | undefined,
  worktreeId: string | undefined
): FloorExecutionRuntimeResolution | undefined {
  if (!store || !worktreeId) {
    return undefined
  }
  if (!canResolveFloorRuntimeForWorktreeId(store)) {
    return undefined
  }
  const repo = store.getRepo(getRepoIdFromWorktreeId(worktreeId))
  return repo ? resolveLocalFloorRuntimeForRepo(store, repo) : undefined
}

/** Plain terminals use the project runtime and fall back to PowerShell for the Windows host shell. */
export function resolvePlainTerminalPtyOptions(
  store: LaunchScopeRuntimeStore | undefined,
  settings: LocalPtySettings | undefined,
  worktreeId: string | undefined,
  requestedShellOverride: string | undefined,
  workspace?: TerminalWorkspaceLaunchScope,
  tabId?: string
): LocalWindowsTerminalRuntimeOptions {
  return resolveLocalPtyOptions(
    settings,
    resolvePlainTerminalFloorRuntime(store, worktreeId, workspace, tabId, workspace?.connectionId),
    requestedShellOverride
  )
}
