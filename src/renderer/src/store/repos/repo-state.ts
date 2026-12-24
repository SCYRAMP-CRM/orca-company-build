import type {
  FolderWorkspaceCreateInput,
  FolderWorkspaceCreateResult
} from '../../../../shared/folder-workspaces/folder-workspace-create'
import type { AddRepoPathOptions } from './add-repo-path-options'
import type { WorkspaceAttachmentMutation } from '../../../../shared/workspace-attachments/workspace-attachment-mutation'
import type { GhAccountBinding } from '../../../../shared/github/accounts/account-binding'
import type { SshRepoReadoption } from '../../../../shared/remote-runtime/ssh/ssh-types'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import type {
  NestedRepoScanResult,
  FloorGroup,
  FloorGroupUpdate,
  FloorGroupMutation,
  FloorGroupImportResult
} from '../../../../shared/project/groups/project-group-types'
import type {
  Floor,
  FloorHostSetup,
  FloorHostSetupCloneArgs,
  FloorHostSetupCreateArgs,
  FloorHostSetupCreateResult,
  FloorHostSetupDeleteArgs,
  FloorHostSetupDeleteResult,
  FloorHostSetupExistingFolderArgs,
  FloorHostSetupResult,
  FloorHostSetupUpdateArgs,
  FloorHostSetupUpdateResult,
  FloorUpdateArgs
} from '../../../../shared/project/project-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { RepoHostTarget } from '../../../../shared/repository/repo-host-identity'
import type {
  FolderWorkspacePathStatus,
  FolderWorkspacePathStatusRequest
} from '../../../../shared/folder-workspaces/folder-workspace-path-status'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { WslMovedFloor } from '../../../../shared/wsl-move/wsl-moved-project'
import type { ConfirmedUnsavedDiscards } from '../slices/worktrees/teardown/removed-workspace-unsaved-files'
import type { HostCatalogIdentity } from '../host-catalog/host-catalog-fence'

export type FolderWorkspaceDeleteOptions = {
  executionHostId?: ExecutionHostId
  /** Retry after the Archive script failed, removing the folder anyway. */
  allowFailedArchiveHook?: boolean
  /** The host call that removes the workspace, when its owner (a bot) must remove it; defaults to folder delete. */
  remove?: () => Promise<boolean>
}
export const ERROR_TOAST_DURATION = 60_000

export type RepoUpdate = Partial<
  Pick<
    Repo,
    | 'displayName'
    | 'badgeColor'
    | 'repoIcon'
    | 'upstream'
    | 'hookSettings'
    | 'editorFormatter'
    | 'worktreeBaseRef'
    | 'worktreeBasePath'
    | 'kind'
    | 'symlinkPaths'
    | 'dictationTerms'
    | 'issueSourcePreference'
    | 'defaultJiraProject'
    | 'forkSyncMode'
    | 'agentWorkspaceTrust'
    | 'externalWorktreeVisibilityPromptDismissedAt'
    | 'externalWorktreeInboxBaselinePaths'
    | 'importedExternalWorktreePaths'
    | 'customWorktreeVisibilitySources'
    | 'worktreeVisibilitySourcePreferences'
    | 'projectGroupId'
  >
> & {
  projectGroupOrder?: number | null
  externalWorktreeVisibility?: Repo['externalWorktreeVisibility'] | null
  agentWorktreeVisibility?: Repo['agentWorktreeVisibility'] | null
  sourceControlAi?: Repo['sourceControlAi'] | null
  externalWorktreeDiscoverySuppressedAt?: Repo['externalWorktreeDiscoverySuppressedAt'] | null
  hiddenAt?: Repo['hiddenAt'] | null
  ghAccount?: GhAccountBinding | null
  workspaceCleanupPolicy?: Repo['workspaceCleanupPolicy'] | null
  browserProfileId?: string | null
}

export type FloorUpdate = FloorUpdateArgs['updates']

export type FolderWorkspaceUpdates = Partial<
  Pick<
    FolderWorkspace,
    | 'name'
    | 'folderPath'
    | 'linkedTask'
    | 'linkedItems'
    | 'linkedTaskSourceContext'
    | 'comment'
    | 'isArchived'
    | 'isUnread'
    | 'isPinned'
    | 'sortOrder'
    | 'manualOrder'
    | 'workspaceStatus'
    | 'createdWithAgent'
    | 'pendingFirstAgentMessageRename'
    | 'firstAgentMessageRenameError'
    | 'lastActivityAt'
    | 'diffComments'
  >
> &
  WorkspaceAttachmentMutation

export type NestedRepoScanControls = {
  scanId?: string
  onProgress?: (scan: NestedRepoScanResult) => void
  /** The host chosen in Add Project: a server's environment id, or `null` for this app. */
  runtimeEnvironmentId: string | null
}

export type NestedRepoScanCancelOptions = {
  runtimeEnvironmentId: string | null
}

export type FolderWorkspacePathStatusCacheEntry = {
  status: FolderWorkspacePathStatus
  checkedAt: number
  requestSnapshot: string
}

export type DeleteFloorGroupWithContainedFloorsOptions = {
  removeContainedProjects: boolean
  // hostId disambiguates which host's group row to delete when the id exists on multiple hosts.
  hostId?: ExecutionHostId
  /** The text a dialog listed when the user confirmed discarding it; other edits are offered back. */
  confirmedDiscards?: ConfirmedUnsavedDiscards
}

export type AllHostCatalogFetchOptions = {
  remoteHosts?: 'include' | 'skip'
}

export type AllHostRepoCatalogFetchOptions = AllHostCatalogFetchOptions & {
  onHostLoaded?: (hostId: ExecutionHostId) => Promise<void>
}

export type FloorRemovalFailure = {
  projectId: string
  reason: string
}

export type DeleteFloorGroupWithContainedFloorsResult =
  | {
      status: 'deleted-group'
      groupId: string
      requestedFloorIds: string[]
      removedFloorIds: string[]
      failedFloorRemovals: FloorRemovalFailure[]
    }
  | {
      status: 'missing-group' | 'group-delete-failed'
      groupId: string
      requestedFloorIds: string[]
      removedFloorIds: []
      failedFloorRemovals: []
    }

/** The owner of the folder being probed: its server's environment id, or `null` for this app. */
export type FolderWorkspacePathStatusRouteOptions = { runtimeEnvironmentId: string | null }

export type { AddRepoPathOptions }

export type RuntimeCatalogFetchOptions = {
  /** Whose catalog to fetch: a server's environment id, or `null` for this app's own. */
  runtimeEnvironmentId: string | null
  /** Conversion must retain its source rows until every destination catalog loads. */
  throwOnError?: boolean
}

export type RepoSlice = {
  repos: readonly Repo[]
  projects: readonly Floor[]
  projectHostSetups: readonly FloorHostSetup[]
  projectGroups: readonly FloorGroup[]
  folderWorkspaces: readonly FolderWorkspace[]
  repoCatalogByHost: Partial<Record<ExecutionHostId, HostCatalogIdentity>>
  folderWorkspaceCatalogByHost: Partial<Record<ExecutionHostId, HostCatalogIdentity>>
  /** Local projects a WSL host now owns: never in `repos`/`folderWorkspaces`, read-only, chats only. */
  wslMovedProjects: readonly WslMovedFloor[]
  fetchWslMovedProjects: () => Promise<void>
  /** Startup only: a stopped WSL host's saved project list, before its live catalog is asked for. */
  seedReposFromHostCatalogSnapshots: () => Promise<void>
  folderWorkspacePathStatuses: Record<string, FolderWorkspacePathStatusCacheEntry>
  /** Host-resolved floating workspace directory; null until the host has answered. */
  floatingWorkspacePath: string | null
  setFloatingWorkspacePath: (path: string) => void
  activeRepoId: string | null
  // Monotonic sequence so overlapping catalog fetches can drop stale same-host results (#7020).
  reposFetchGeneration: number
  pendingSshRepoReadoptions: readonly SshRepoReadoption[]
  recordSshRepoReadoptions: (readoptions: readonly SshRepoReadoption[]) => void
  fetchRepos: (options: RuntimeCatalogFetchOptions) => Promise<void>
  fetchReposForAllHosts: (options?: AllHostRepoCatalogFetchOptions) => Promise<void>
  awaitLocalRepoCatalogSettlement: () => Promise<void>
  fetchRuntimeEnvironmentRepos: (environmentId: string) => Promise<Repo[]>
  fetchProjectGroups: (options: RuntimeCatalogFetchOptions) => Promise<void>
  fetchProjectGroupsForAllHosts: (options?: AllHostCatalogFetchOptions) => Promise<void>
  fetchFolderWorkspaces: (options: RuntimeCatalogFetchOptions) => Promise<void>
  fetchFolderWorkspacesForAllHosts: (options?: AllHostCatalogFetchOptions) => Promise<void>
  addRepo: () => Promise<Repo | null>
  addRepoPath: (
    path: string,
    kind?: 'git' | 'folder',
    options?: AddRepoPathOptions
  ) => Promise<Repo | null>
  setupProjectExistingFolder: (
    args: FloorHostSetupExistingFolderArgs
  ) => Promise<FloorHostSetupResult | null>
  createProjectHostSetup: (
    args: FloorHostSetupCreateArgs
  ) => Promise<FloorHostSetupCreateResult | null>
  updateProjectHostSetup: (
    args: FloorHostSetupUpdateArgs
  ) => Promise<FloorHostSetupUpdateResult | null>
  deleteProjectHostSetup: (
    args: FloorHostSetupDeleteArgs
  ) => Promise<FloorHostSetupDeleteResult | null>
  setupProjectClone: (args: FloorHostSetupCloneArgs) => Promise<FloorHostSetupResult | null>
  addNonGitFolder: (path: string, options?: AddRepoPathOptions) => Promise<Repo | null>
  scanNestedRepos: (
    path: string,
    connectionId: string | undefined,
    controls: NestedRepoScanControls
  ) => Promise<NestedRepoScanResult | null>
  cancelNestedRepoScan: (scanId: string, options: NestedRepoScanCancelOptions) => Promise<boolean>
  importNestedRepos: (args: {
    parentPath: string
    groupName: string
    projectPaths: string[]
    connectionId?: string
    scanId?: string
    runtimeEnvironmentId: string | null
    mode: 'project' | 'group' | 'separate'
  }) => Promise<FloorGroupImportResult | null>
  /** `hostId` is the host of the project that seeds the group. */
  createProjectGroup: (name: string, hostId: ExecutionHostId) => Promise<FloorGroup | null>
  createFolderWorkspace: (
    args: FolderWorkspaceCreateInput,
    options: FolderWorkspacePathStatusRouteOptions & { signal?: AbortSignal }
  ) => Promise<FolderWorkspaceCreateResult | null>
  getFolderWorkspacePathStatusCacheKey: (
    request: FolderWorkspacePathStatusRequest,
    options: FolderWorkspacePathStatusRouteOptions
  ) => string
  getFreshFolderWorkspacePathStatus: (
    request: FolderWorkspacePathStatusRequest,
    options: FolderWorkspacePathStatusRouteOptions
  ) => FolderWorkspacePathStatus | null
  fetchFolderWorkspacePathStatus: (
    request: FolderWorkspacePathStatusRequest,
    options: { force?: boolean } & FolderWorkspacePathStatusRouteOptions
  ) => Promise<FolderWorkspacePathStatus | null>
  updateFolderWorkspace: (
    folderWorkspaceId: string,
    updates: FolderWorkspaceUpdates,
    options?: { executionHostId?: ExecutionHostId }
  ) => Promise<boolean>
  deleteFolderWorkspace: (
    folderWorkspaceId: string,
    options?: FolderWorkspaceDeleteOptions
  ) => Promise<boolean>
  // options.hostId targets a specific host's row + RPC target when the id exists on multiple hosts; else the group's own host owns the call.
  updateProjectGroup: (
    groupId: string,
    updates: FloorGroupUpdate,
    options?: { hostId?: ExecutionHostId }
  ) => Promise<boolean>
  updateProjectGroups: (
    mutations: readonly (FloorGroupMutation & { hostId?: ExecutionHostId })[]
  ) => Promise<boolean>
  deleteProjectGroup: (groupId: string, options?: { hostId?: ExecutionHostId }) => Promise<boolean>
  deleteProjectGroupWithContainedProjects: (
    groupId: string,
    options: DeleteFloorGroupWithContainedFloorsOptions
  ) => Promise<DeleteFloorGroupWithContainedFloorsResult>
  // The row itself, not its id: twins share an id, and a paired server's twins share a host too.
  moveProjectToGroup: (
    floor: RepoHostTarget,
    groupId: string | null,
    order?: number,
    // options.errorFeedback defaults to 'toast'; 'silent' is for bulk callers that report their own summary.
    options?: { errorFeedback?: 'toast' | 'silent' }
  ) => Promise<boolean>
  // options.hostId is required: a bare id can resolve to another host's row (#13071). Removes nothing when that host has no row.
  // options.errorFeedback defaults to 'silent' so bulk/background callers keep their own aggregate reporting.
  removeProject: (
    floorId: string,
    options: {
      hostId: ExecutionHostId
      errorFeedback?: 'toast' | 'silent'
      automaticCleanup?: boolean
      confirmedDiscards?: ConfirmedUnsavedDiscards
      /** Paired servers only: skip the unreachable server now and replay its repo.rm on reconnect. */
      localOnly?: boolean
    }
  ) => Promise<void>
  updateProject: (
    floorId: string,
    updates: FloorUpdate,
    hostId: ExecutionHostId
  ) => Promise<boolean>
  // options.hostId targets a specific host's row + RPC target when the id exists on multiple hosts; else the focused host is assumed.
  updateRepo: (
    floorId: string,
    updates: RepoUpdate,
    options?: { hostId?: ExecutionHostId }
  ) => Promise<boolean>
  setActiveRepo: (floorId: string | null) => void
  reorderRepos: (orderedIds: string[]) => Promise<void>
}
