import type { ExecutionHostId } from '../execution-host/execution-host'
import type { RepoIcon } from '../repository/appearance/repo-icon'
import type { GitRemoteIdentity } from '../git/remotes/git-remote-identity'
import type { LocalWindowsRuntimePreference } from '../execution-host/project-runtime-preference'
import type { RepoHookSettings } from '../workspace-setup/orca-yaml-hook-types'
import type { RepoSourceControlAiOverrides } from '../source-control/ai/settings/source-control-ai-settings-types'
import type { Repo, RepoKind } from '../repository/repo-types'
import type { FloorHostSetupTarget } from './host-setup/project-host-setup-target'
import type { FloorConfig, FloorMember } from './project-config-types'
import type { FloorCloudTarget } from './cloud/project-cloud-target-types'

export type {
  FloorCloudExternalVaultConfig as ProjectCloudExternalVaultConfig,
  FloorCloudMachineSize as ProjectCloudMachineSize,
  FloorCloudSecretProviderMode as ProjectCloudSecretProviderMode,
  FloorCloudTarget as ProjectCloudTarget
} from './cloud/project-cloud-target-types'

export type {
  FloorAgentDefaults as ProjectAgentDefaults,
  FloorAwsSecretsManagerConnector as ProjectAwsSecretsManagerConnector,
  FloorConfig as ProjectConfig,
  FloorConfigSource as ProjectConfigSource,
  FloorMcpServerEntry as ProjectMcpServerEntry,
  FloorMcpServerOverride as ProjectMcpServerOverride,
  FloorMember as ProjectMember,
  FloorMemberKind as ProjectMemberKind,
  FloorOnePasswordConnector as ProjectOnePasswordConnector,
  FloorSecretConnectorsConfig as ProjectSecretConnectorsConfig,
  FloorSecretDeclaration as ProjectSecretDeclaration,
  FloorSecretStage as ProjectSecretStage
} from './project-config-types'

export type FloorProviderIdentity = {
  provider: 'github'
  owner: string
  repo: string
  host?: string
}

export type Floor = {
  id: string
  displayName: string
  badgeColor: string
  repoIcon?: RepoIcon | null
  kind?: RepoKind
  /** Short uppercase prefix for workspace/thread references (e.g. ORCA). */
  shortCode?: string
  /** True for user-created standalone (repoless or multi-member) projects that survive repo projection sync. */
  isStandalone?: boolean
  /** Ordered catalog of 0..N git repos or non-git folders belonging to this project. */
  members?: FloorMember[]
  /** Portable project-level configuration overrides (never holds raw secret values). */
  config?: FloorConfig
  /** Optional Orca Cloud execution target configuration (replaces standalone Cloud environments/projects). */
  cloudTarget?: FloorCloudTarget
  /** Monotonic timestamp of the latest portable config/member edit for field-wise cross-host merge. */
  configUpdatedAt?: number
  providerIdentity?: FloorProviderIdentity
  gitRemoteIdentity?: GitRemoteIdentity
  /** Local Windows projects inherit the global runtime default unless this override is set. */
  localWindowsRuntimePreference?: LocalWindowsRuntimePreference
  sourceRepoIds: string[]
  createdAt: number
  updatedAt: number
}

export type FloorCreateArgs = {
  id?: string
  displayName: string
  badgeColor?: string
  repoIcon?: RepoIcon | null
  shortCode?: string
  members?: FloorMember[]
  config?: FloorConfig
}

export type FloorUpdateArgs = {
  projectId: string
  updates: Partial<
    Pick<
      Floor,
      | 'displayName'
      | 'badgeColor'
      | 'repoIcon'
      | 'shortCode'
      | 'members'
      | 'config'
      | 'localWindowsRuntimePreference'
    >
  >
}

export type FloorHostSetupState = 'ready' | 'not-set-up' | 'setting-up' | 'error' | 'unsupported'
export type FloorHostSetupMethod =
  | 'legacy-repo'
  | 'imported-existing-folder'
  | 'cloned'
  | 'provisioned'
export type RepoFloorHostSetupMethod = Extract<
  FloorHostSetupMethod,
  'imported-existing-folder' | 'cloned'
>

export type FloorHostSetup = {
  id: string
  projectId: string
  /** Optional ProjectMember.id when a multi-member project has multiple setups on the same host. */
  memberId?: string
  hostId: ExecutionHostId
  repoId: string
  path: string
  displayName: string
  kind?: RepoKind
  connectionId?: string | null
  executionHostId?: ExecutionHostId | null
  /** Renderer projection of the paired runtime that owns this setup's transport. */
  runtimeOwnerEnvironmentId?: string
  worktreeBasePath?: string
  hookSettings?: RepoHookSettings
  gitUsername?: string
  setupState: FloorHostSetupState
  setupMethod: FloorHostSetupMethod
  sourceControlAi?: RepoSourceControlAiOverrides
  createdAt: number
  updatedAt: number
}

export type FloorHostSetupExistingFolderArgs = {
  projectId: string
  projectProviderIdentity?: FloorProviderIdentity
  hostId: ExecutionHostId
  path: string
  kind?: RepoKind
  displayName?: string
  setupMethod?: RepoFloorHostSetupMethod
}

export type FloorHostSetupCreateArgs = {
  projectId: string
  memberId?: string
  hostId: ExecutionHostId
  setupId?: string
  path?: string
  kind?: RepoKind
  displayName?: string
  worktreeBasePath?: string
  gitUsername?: string
  setupState?: FloorHostSetupState
  setupMethod?: Exclude<FloorHostSetupMethod, 'legacy-repo'>
}

export type FloorHostSetupCloneArgs = {
  projectId: string
  projectProviderIdentity?: FloorProviderIdentity
  hostId: ExecutionHostId
  url: string
  destination: string
  /** Folder created under destination; defaults to the repository name from the URL. */
  folderName?: string
  displayName?: string
}

export type FloorHostSetupUpdateArgs = FloorHostSetupTarget & {
  expectedProjectId?: string
  expectedUpdatedAt?: number
  updates: Partial<
    Pick<
      FloorHostSetup,
      | 'displayName'
      | 'path'
      | 'worktreeBasePath'
      | 'setupState'
      | 'setupMethod'
      | 'gitUsername'
      | 'kind'
    >
  >
}

export type FloorHostSetupDeleteArgs = FloorHostSetupTarget & {
  expectedProjectId?: string
  expectedUpdatedAt?: number
  /** `false` refuses while the project has live terminals or workspace metadata; absent skips the check. */
  force?: boolean
}

export type FloorHostSetupResult = {
  project: Floor
  setup: FloorHostSetup
  repo: Repo
}

export type FloorHostSetupCreateResult = {
  project: Floor
  setup: FloorHostSetup
}

export type FloorHostSetupUpdateResult = {
  project: Floor
  setup: FloorHostSetup
  repo?: Repo
}

export type FloorHostSetupDeleteResult = {
  project: Floor
  setup: FloorHostSetup
  repo?: Repo
}

/** Preserve the public names consumed by existing mobile builds. */
export { type FloorHostSetup as ProjectHostSetup }
