import type { ExecutionHostId } from '../execution-host/execution-host'
import type { GitRemoteIdentity } from '../git/remotes/git-remote-identity'
import type { FloorProviderIdentity } from './project-types'

export type FloorMemberKind = 'git' | 'folder'

export type FloorMember = {
  id: string
  displayName: string
  kind: FloorMemberKind
  /** Optional registered Repo id when linked to an existing host repo row. */
  repoId?: string
  /** Optional host path when added directly from disk without creating a separate top-level Repo. */
  sourcePath?: string
  /** Owning execution host for a direct-from-disk `sourcePath` member. */
  sourceHostId?: ExecutionHostId
  providerIdentity?: FloorProviderIdentity
  gitRemoteIdentity?: GitRemoteIdentity
  /** Preferred git remote name when creating TaskFolder worktrees (defaults to origin). */
  defaultRemote?: string
  defaultBaseBranch?: string
  /** Relative path inside a multi-repo TaskFolder; defaults to displayName when omitted. */
  relativePath?: string
  /** Short 1-line summary (e.g. from README/manifests). */
  description?: string
}

export type FloorSecretStage = 'build' | 'runtime' | 'both'

/** Portable secret requirement metadata. Never carries raw values or external vault references. */
export type FloorSecretDeclaration = {
  name: string
  description?: string
  required?: boolean
  stage?: FloorSecretStage
}

export type FloorMcpServerOverride = {
  enabled?: boolean
  url?: string
  command?: string
  args?: string[]
  /** Names of declared secrets/env vars this server requires; values resolve on the executing host. */
  envVarNames?: string[]
}

export type FloorMcpServerEntry = boolean | FloorMcpServerOverride

export type FloorAgentDefaults = {
  agent?: string
  model?: string
  effort?: string
  permissionMode?: string
}

export type FloorAwsSecretsManagerConnector = {
  enabled: boolean
  /** IAM role ARN assumed via OIDC in cloud sandboxes (optional for local aws CLI). */
  roleArn?: string
  region: string
  /** Optional local AWS CLI profile for desktop/remote hosts. */
  localProfile?: string
}

export type FloorOnePasswordConnector = {
  enabled: boolean
  /** Optional 1Password vault name or ID to scope secret lookups. */
  vault?: string
  /** Optional 1Password Connect / OIDC host URL; omit to use 1Password CLI or Service Account. */
  connectHost?: string
  /** Optional local 1Password CLI account shorthand. */
  account?: string
}

/** Portable OIDC / vault connector configuration (never stores static credentials). */
export type FloorSecretConnectorsConfig = {
  awsSecretsManager?: FloorAwsSecretsManagerConnector
  onepassword?: FloorOnePasswordConnector
}

export type FloorConfig = {
  /** Sparse per-name overrides: `false` disables an inherited server, `true` enables, object overrides/adds. */
  mcpServers?: Record<string, FloorMcpServerEntry>
  /** Sparse per-name overrides: `true` disables an inherited skill, `false` re-enables it. */
  disabledSkills?: Record<string, boolean>
  agentDefaults?: FloorAgentDefaults
  /** Optional project-relative path to shared instructions (e.g. AGENTS.md). */
  instructionsPath?: string
  /** Plain, non-secret environment variables injected into worktrees, agents, and hooks. */
  envVars?: Record<string, string>
  /** Portable secret names required by this project (values live in host-scoped secret bindings). */
  secretDeclarations?: FloorSecretDeclaration[]
  /** OIDC / vault connector metadata for resolving project secrets without static keys. */
  secretConnectors?: FloorSecretConnectorsConfig
}

export type FloorConfigSource = 'project' | 'host' | 'orca.yaml' | 'default'
