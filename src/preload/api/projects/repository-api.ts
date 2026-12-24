import type { GroupHookCheckResult } from '../../../shared/project/groups/project-group-hooks'
import type { RepoCreateFailure } from '../../../shared/repository/creation/repo-create-failure-copy'
import type {
  CloneTargetArgs,
  CloneTargetCheck
} from '../../../shared/git/clone/clone-target-check'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'
import type { GhAccountBinding } from '../../../shared/github/accounts/account-binding'
import type {
  NestedRepoScanResult,
  FloorGroup,
  FloorGroupUpdate,
  FloorGroupMutation,
  FloorGroupImportMode,
  FloorGroupImportResult
} from '../../../shared/project/groups/project-group-types'
import type {
  Floor,
  FloorCreateArgs,
  FloorHostSetup,
  FloorHostSetupCreateArgs,
  FloorHostSetupCreateResult,
  FloorHostSetupDeleteArgs,
  FloorHostSetupDeleteResult,
  FloorHostSetupExistingFolderArgs,
  FloorHostSetupResult,
  FloorHostSetupUpdateArgs,
  FloorHostSetupUpdateResult,
  ProjectSecretDeclaration,
  FloorUpdateArgs
} from '../../../shared/project/project-types'
import type {
  FloorSecretBindingSummary,
  FloorSecretCheckEntry
} from '../../../shared/project/secrets/project-secret-types'
import type { MultiRepoWorkspaceStatusSnapshot } from '../../../shared/project/source-control/multi-repo-source-control-types'
import type { TaskFolderMemberCheckout } from '../../../shared/project/task-folder/task-folder-types'
import type {
  BaseRefDefaultResult,
  BaseRefSearchResult,
  Repo
} from '../../../shared/repository/repo-types'
import type { WslMovedFloor } from '../../../shared/wsl-move/wsl-moved-project'
import type { HostRepoCatalogSnapshot } from '../../../shared/execution-host/host-repo-catalog-snapshot'

export type RepositoryApi = {
  list: () => Promise<Repo[]>
  /** Local projects a WSL host now owns: read-only, listed only for their existing chats. */
  listWslMoved: () => Promise<WslMovedFloor[]>
  /** Saved WSL host project lists by environment id; desktop-only, never contacts a host. */
  listHostCatalogSnapshots: () => Promise<Record<string, HostRepoCatalogSnapshot>>
  add: (args: {
    path: string
    kind?: 'git' | 'folder'
    displayName?: string
  }) => Promise<{ repo: Repo } | { error: string }>
  removeForHost: (args: { repoId: string; hostId: string }) => Promise<void>
  reorder: (args: { orderedIds: string[] }) => Promise<{ status: 'applied' | 'rejected' }>
  reorderForHost: (args: {
    orderedIds: string[]
    hostId: string
  }) => Promise<{ status: 'applied' | 'rejected' }>
  update: (args: {
    repoId: string
    hostId?: ExecutionHostId
    updates: Partial<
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
        | 'issueSourcePreference'
        | 'defaultJiraProject'
        | 'externalWorktreeVisibilityPromptDismissedAt'
        | 'externalWorktreeInboxBaselinePaths'
        | 'importedExternalWorktreePaths'
        | 'customWorktreeVisibilitySources'
        | 'worktreeVisibilitySourcePreferences'
        | 'projectGroupId'
        | 'forkSyncMode'
        | 'agentWorkspaceTrust'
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
  }) => Promise<Repo>
  pickFolder: () => Promise<string | null>
  pickFolders: () => Promise<string[]>
  pickDirectory: () => Promise<string | null>
  clone: (args: CloneTargetArgs) => Promise<Repo>
  checkCloneTarget: (args: CloneTargetArgs) => Promise<CloneTargetCheck>
  cloneAbort: () => Promise<void>
  create: (args: {
    parentPath: string
    name: string
    kind: 'git' | 'folder'
  }) => Promise<{ repo: Repo } | RepoCreateFailure>
  isGitAvailable: () => Promise<boolean>
  getDefaultCreateProjectParent: () => Promise<string>
  onCloneProgress: (callback: (data: { phase: string; percent: number }) => void) => () => void
  getBaseRefDefault: (args: {
    repoId: string
    hostId?: ExecutionHostId
  }) => Promise<BaseRefDefaultResult>
  searchBaseRefs: (args: {
    repoId: string
    query: string
    limit?: number
    hostId?: ExecutionHostId
  }) => Promise<string[]>
  searchBaseRefDetails: (args: {
    repoId: string
    query: string
    limit?: number
    hostId?: ExecutionHostId
  }) => Promise<BaseRefSearchResult[]>
  onChanged: (callback: () => void) => () => void
}

export type SetFloorSecretBindingArgs =
  | { projectId: string; name: string; kind: 'host-vault'; literalValue: string }
  | {
      projectId: string
      name: string
      kind: 'aws-secrets-manager'
      secretId: string
      jsonKey?: string
      region?: string
      profile?: string
    }
  | { projectId: string; name: string; kind: 'onepassword'; reference: string; account?: string }
  | { projectId: string; name: string; kind: 'host-env'; envVarName: string }

export type FloorsApi = {
  list: () => Promise<Floor[]>
  create: (args: FloorCreateArgs) => Promise<Floor>
  deleteStandalone: (args: { projectId: string }) => Promise<Floor | null>
  update: (args: FloorUpdateArgs) => Promise<Floor | null>
  getMultiRepoStatus: (args: {
    worktreeId?: string
    workspaceRoot: string
    explicitMembers?: TaskFolderMemberCheckout[]
    discoverNested?: boolean
    maxDepth?: number
    ignoreRelativePaths?: string[]
  }) => Promise<MultiRepoWorkspaceStatusSnapshot>
  listSecretBindings: (args: { projectId: string }) => Promise<FloorSecretBindingSummary[]>
  setSecretBinding: (args: SetFloorSecretBindingArgs) => Promise<FloorSecretBindingSummary>
  deleteSecretBinding: (args: { projectId: string; name: string }) => Promise<boolean>
  probeMemberPath: (args: { path: string }) => Promise<{
    path: string
    displayName: string
    kind: 'git' | 'folder'
    gitRemoteIdentity?: { canonicalKey: string; remoteName: string; remoteUrl: string }
  }>
  checkSecretsReadiness: (args: {
    projectId: string
    declarations: ProjectSecretDeclaration[]
    fresh?: boolean
  }) => Promise<{
    ready: boolean
    entries: FloorSecretCheckEntry[]
    protectionGap: string | null
  }>
  commitCompanionMember: (args: {
    worktreeId: string
    memberRootPath: string
    message: string
    stageAllIfIndexEmpty?: boolean
  }) => Promise<{ commitHash: string; committedStagedOnly: boolean }>
  pushCompanionMember: (args: {
    worktreeId: string
    memberRootPath: string
  }) => Promise<{ branch: string; remote: string; compareUrl: string | null }>
  getCompanionFileDiff: (args: {
    worktreeId: string
    memberRootPath: string
    filePath: string
    untracked?: boolean
  }) => Promise<{ diff: string }>
  listHostSetups: () => Promise<FloorHostSetup[]>
  createHostSetup: (args: FloorHostSetupCreateArgs) => Promise<FloorHostSetupCreateResult>
  setupExistingFolder: (args: FloorHostSetupExistingFolderArgs) => Promise<FloorHostSetupResult>
  updateHostSetup: (args: FloorHostSetupUpdateArgs) => Promise<FloorHostSetupUpdateResult>
  deleteHostSetup: (args: FloorHostSetupDeleteArgs) => Promise<FloorHostSetupDeleteResult>
}

export type FloorGroupsApi = {
  checkHooks: (args: { groupId: string; background?: boolean }) => Promise<GroupHookCheckResult>
  list: () => Promise<FloorGroup[]>
  create: (args: {
    name: string
    parentPath?: string | null
    connectionId?: string | null
    parentGroupId?: string | null
    createdFrom?: FloorGroup['createdFrom']
  }) => Promise<FloorGroup>
  update: (args: { groupId: string; updates: FloorGroupUpdate }) => Promise<FloorGroup | null>
  updateMany: (args: { mutations: readonly FloorGroupMutation[] }) => Promise<FloorGroup[] | null>
  delete: (args: { groupId: string }) => Promise<boolean>
  upgradeToMultiRepoProject: (args: {
    groupId: string
  }) => Promise<{ upgraded: boolean; projectId?: string; repoId?: string }>
  moveProject: (args: {
    projectId: string
    groupId: string | null
    order?: number
    hostId?: string
  }) => Promise<Repo | null>
  scanNested: (args: {
    path: string
    connectionId?: string
    scanId?: string
    options?: Record<string, unknown>
  }) => Promise<NestedRepoScanResult>
  cancelNestedScan: (args: { scanId: string }) => Promise<boolean>
  onNestedScanProgress: (
    callback: (data: { scanId: string; scan: NestedRepoScanResult }) => void
  ) => () => void
  importNested: (args: {
    parentPath: string
    groupName: string
    projectPaths: string[]
    connectionId?: string
    scanId?: string
    mode: FloorGroupImportMode
  }) => Promise<FloorGroupImportResult>
}
