import type { RepoHookSettings } from '../../workspace-setup/orca-yaml-hook-types'
export type FloorGroupCreatedFrom = 'manual' | 'folder-scan' | 'migration'

export type FloorGroup = {
  id: string
  name: string
  parentPath: string | null
  hookSettings?: RepoHookSettings
  /** SSH target ID for folder-backed groups imported from a remote root. */
  connectionId?: string | null
  /** Renderer-owned host stamp for groups fetched from a runtime environment. */
  executionHostId?: string | null
  parentGroupId: string | null
  createdFrom: FloorGroupCreatedFrom
  tabOrder: number
  rootProjectOrder?: number
  isCollapsed: boolean
  color: string | null
  createdAt: number
  updatedAt: number
}

export type FloorGroupUpdate = Partial<
  Pick<FloorGroup, 'name' | 'isCollapsed' | 'tabOrder' | 'color' | 'hookSettings'>
> & { rootProjectOrder?: number | null }

export type FloorGroupMutation = { groupId: string; updates: FloorGroupUpdate }

export type FloorGroupParentMove = { groupId: string; parentGroupId: string }

export type NestedRepoScanOptions = {
  maxDepth?: number
  maxRepos?: number
  timeoutMs?: number | null
}

export type NestedRepoCandidate = {
  path: string
  displayName: string
  depth: number
}

export type NestedRepoScanResult = {
  selectedPath: string
  selectedPathKind: 'git_repo' | 'non_git_folder'
  repos: NestedRepoCandidate[]
  truncated: boolean
  timedOut: boolean
  stopped: boolean
  durationMs: number
  maxDepth: number
  maxRepos: number
  timeoutMs: number | null
}

export type FloorGroupImportMode = 'project' | 'group' | 'separate'

export type FloorGroupImportErrorCode = 'not_in_scan' | 'not_git_repository' | 'import_failed'

export type FloorGroupImportFloorResult = {
  path: string
  projectId?: string
  status: 'imported' | 'already-known' | 'failed'
  error?: string
  errorCode?: FloorGroupImportErrorCode
}

export type FloorGroupImportResult = {
  group?: FloorGroup
  projects: FloorGroupImportFloorResult[]
  importedCount: number
  alreadyKnownCount: number
  failedCount: number
}

/** Compatibility for existing mobile and extension clients. */
export type { FloorGroup as ProjectGroup }
