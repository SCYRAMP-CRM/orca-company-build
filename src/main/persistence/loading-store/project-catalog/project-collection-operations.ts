import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import type { FloorGroup } from '../../../../shared/project/groups/project-group-types'
import type {
  Floor,
  FloorCreateArgs,
  FloorHostSetup,
  FloorHostSetupCreateArgs,
  FloorHostSetupCreateResult,
  FloorHostSetupDeleteArgs,
  FloorHostSetupDeleteResult,
  FloorHostSetupUpdateArgs,
  FloorHostSetupUpdateResult,
  FloorUpdateArgs
} from '../../../../shared/project/project-types'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { RepoHostTarget } from '../../../../shared/repository/repo-host-identity'
import { FloorGroupPersistenceOperations } from '../../tracking-repos/project-group-operations'
import { FolderWorkspacePersistenceOperations } from '../../restoring-sessions/folder-workspace-operations'
import { FloorHostPersistenceOperations } from '../../tracking-repos/project-host-operations'

import type { StoreRuntimeState } from '../store-runtime-state'

import {
  type RepoLifecycleOperations,
  hydrateRepo,
  updateRepoBackedFloorHostSetup,
  updateIndependentFloorHostSetup,
  pruneMobileClientTabSelections
} from './repo-lifecycle-operations'
import { type WriteSchedulingOperations, scheduleSave } from '../profile-writing/write-scheduling'
import {
  type MetadataLineageOperations,
  removeWorkspaceLineageForRemovedFolder
} from '../workspace-lineage/metadata-lineage-operations'
import { bumpLocalWorktreeScanGeneration } from '../../../workspaces/catalog/local-worktree-scan-generation'
import { dropOrcadTerminalRestoreHintsForWorktrees } from '../../migrating-orcad-catalog/terminal-history/orcad-terminal-restore-hint-store'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import {
  applyWslMoveRetainedMarks,
  type WslMoveRetainedMark
} from '../../moving-wsl-projects/cutover-recovery/wsl-move-retained-marks'
import {
  FOLDER_SCAN_UPGRADE_SAVE_DOMAINS,
  upgradeFolderScanGroupToMultiRepoFloor,
  type FolderScanGroupUpgradeResult
} from '../profile-loading/folder-scan-group-project-migration'

type FloorCollectionOperationsRuntime = Pick<
  StoreRuntimeState,
  | 'folderWorkspaceOperations'
  | 'gitUsernameCache'
  | 'projectGroupOperations'
  | 'projectHostOperations'
  | 'state'
  | 'stateWriteListeners'
  | 'orcadTerminalRestoreHints'
>

const floorCollectionOperationsContext = Symbol('ProjectCollectionOperations')
type FloorCollectionOperationsContext = {
  runtime: FloorCollectionOperationsRuntime
  repos: RepoLifecycleOperations
  scheduling: WriteSchedulingOperations
  metadata: MetadataLineageOperations
}

export class FloorCollectionOperations {
  readonly [floorCollectionOperationsContext]: FloorCollectionOperationsContext

  constructor(
    runtime: FloorCollectionOperationsRuntime,
    repos: RepoLifecycleOperations,
    scheduling: WriteSchedulingOperations,
    metadata: MetadataLineageOperations
  ) {
    this[floorCollectionOperationsContext] = {
      runtime,
      repos,
      scheduling,
      metadata
    }
  }

  getRepos(): Repo[] {
    return getFloorHostOperations(this).getRepos()
  }

  getProjects(): Floor[] {
    return getFloorHostOperations(this).getProjects()
  }

  createProject(args: FloorCreateArgs): Floor {
    return getFloorHostOperations(this).createProject(args)
  }

  deleteStandaloneProject(target: { projectId: string }): Floor | null {
    return getFloorHostOperations(this).deleteStandaloneProject(target)
  }

  updateProject(id: string, updates: FloorUpdateArgs['updates']): Floor | null {
    return getFloorHostOperations(this).updateProject(id, updates)
  }

  upgradeProjectGroupToMultiRepoProject(target: { groupId: string }): FolderScanGroupUpgradeResult {
    const context = this[floorCollectionOperationsContext]
    const result = upgradeFolderScanGroupToMultiRepoFloor(context.runtime.state, target.groupId, {
      allowCustomHooks: true
    })
    if (result.upgraded) {
      scheduleSave(context.scheduling, FOLDER_SCAN_UPGRADE_SAVE_DOMAINS)
    }
    return result
  }

  getProjectHostSetups(): FloorHostSetup[] {
    return getFloorHostOperations(this).getProjectHostSetups()
  }

  createProjectHostSetup(args: FloorHostSetupCreateArgs): FloorHostSetupCreateResult | null {
    return getFloorHostOperations(this).createProjectHostSetup(args)
  }

  updateProjectHostSetup(args: FloorHostSetupUpdateArgs): FloorHostSetupUpdateResult | null {
    return getFloorHostOperations(this).updateProjectHostSetup(args)
  }

  deleteProjectHostSetup(args: FloorHostSetupDeleteArgs): FloorHostSetupDeleteResult | null {
    return getFloorHostOperations(this).deleteProjectHostSetup(args)
  }

  getRepoCount(): number {
    return getFloorHostOperations(this).getRepoCount()
  }

  getRepo(id: string): Repo | undefined {
    return getFloorHostOperations(this).getRepo(id)
  }

  getRepoForHost(id: string, hostId: ExecutionHostId): Repo | undefined {
    return getFloorHostOperations(this).getRepoForHost(id, hostId)
  }

  getRepoRegistrations(id: string): readonly RepoHostTarget[] {
    return getFloorHostOperations(this).getRepoRegistrations(id)
  }

  setResolvedRepoGitUsername(
    target: Pick<Repo, 'id' | 'connectionId' | 'executionHostId'>,
    username: string
  ): boolean {
    return getFloorHostOperations(this).setResolvedRepoGitUsername(target, username)
  }

  getProjectGroup(id: string): FloorGroup | undefined {
    return getFloorGroupOperations(this).getProjectGroup(id)
  }

  getProjectGroups(): FloorGroup[] {
    return getFloorGroupOperations(this).getProjectGroups()
  }

  createProjectGroup(
    input: Parameters<FloorGroupPersistenceOperations['createProjectGroup']>[0]
  ): FloorGroup {
    return getFloorGroupOperations(this).createProjectGroup(input)
  }

  updateProjectGroup(
    groupId: string,
    updates: Parameters<FloorGroupPersistenceOperations['updateProjectGroup']>[1]
  ): FloorGroup | null {
    return getFloorGroupOperations(this).updateProjectGroup(groupId, updates)
  }

  setProjectGroupParents(
    moves: Parameters<FloorGroupPersistenceOperations['setProjectGroupParents']>[0]
  ): FloorGroup[] {
    return getFloorGroupOperations(this).setProjectGroupParents(moves)
  }

  deleteProjectGroup(groupId: string): boolean {
    return getFloorGroupOperations(this).deleteProjectGroup(groupId)
  }

  updateProjectGroups(
    mutations: Parameters<FloorGroupPersistenceOperations['updateProjectGroups']>[0]
  ): FloorGroup[] | null {
    return getFloorGroupOperations(this).updateProjectGroups(mutations)
  }

  getFolderWorkspaces(): FolderWorkspace[] {
    return getFolderWorkspaceOperations(this).getFolderWorkspaces()
  }

  getFolderWorkspace(id: string): FolderWorkspace | undefined {
    return getFolderWorkspaceOperations(this).getFolderWorkspace(id)
  }

  createFolderWorkspace(
    input: Parameters<FolderWorkspacePersistenceOperations['createFolderWorkspace']>[0]
  ): FolderWorkspace {
    return getFolderWorkspaceOperations(this).createFolderWorkspace(input)
  }

  updateFolderWorkspace(
    id: string,
    updates: Parameters<FolderWorkspacePersistenceOperations['updateFolderWorkspace']>[1]
  ): FolderWorkspace | null {
    return getFolderWorkspaceOperations(this).updateFolderWorkspace(id, updates)
  }

  removeFolderWorkspace(id: string): boolean {
    const removed = getFolderWorkspaceOperations(this).removeFolderWorkspace(id)
    if (removed) {
      const workspaceKey = folderWorkspaceKey(id)
      dropOrcadTerminalRestoreHintsForWorktrees(
        this[floorCollectionOperationsContext].runtime.orcadTerminalRestoreHints,
        (worktreeId) => worktreeId === workspaceKey
      )
    }
    return removed
  }

  moveProjectToGroup(target: RepoHostTarget, groupId: string | null, order?: number): Repo | null {
    return getFolderWorkspaceOperations(this).moveProjectToGroup(target, groupId, order)
  }

  /** The WSL mover's retention pass only; returns how many rows changed. */
  setWslMoveRetainedMarks(marks: readonly WslMoveRetainedMark[]): number {
    const { runtime, scheduling } = this[floorCollectionOperationsContext]
    const changed = applyWslMoveRetainedMarks(runtime.state, marks)
    if (changed > 0) {
      scheduleSave(scheduling, ['repos', 'folderWorkspaces'])
    }
    return changed
  }
}

export function getFloorHostOperations(
  owner: FloorCollectionOperations
): FloorHostPersistenceOperations {
  const { runtime } = owner[floorCollectionOperationsContext]
  if (!runtime.projectHostOperations) {
    const operations = createFloorHostOperations(owner)
    // Repo writes save the `repos` domain; load and migration save everything.
    runtime.stateWriteListeners.add((domains) => {
      if (!domains || domains.includes('repos')) {
        operations.invalidateRepoIndex()
      }
    })
    runtime.projectHostOperations = operations
  }
  return runtime.projectHostOperations
}

function createFloorHostOperations(
  owner: FloorCollectionOperations
): FloorHostPersistenceOperations {
  return new FloorHostPersistenceOperations({
    state: owner[floorCollectionOperationsContext].runtime.state,
    gitUsernameCache: owner[floorCollectionOperationsContext].runtime.gitUsernameCache,
    bumpLocalWorktreeScanGeneration,
    hydrateRepo: (repo) => hydrateRepo(owner[floorCollectionOperationsContext].repos, repo),
    updateRepoBackedProjectHostSetup: (setup, repo, updates) =>
      updateRepoBackedFloorHostSetup(
        owner[floorCollectionOperationsContext].repos,
        setup,
        repo,
        updates
      ),
    updateIndependentProjectHostSetup: (setup, updates) =>
      updateIndependentFloorHostSetup(
        owner[floorCollectionOperationsContext].repos,
        setup,
        updates
      ),
    removeProjectForHost: (target) =>
      owner[floorCollectionOperationsContext].repos.removeProjectForHost(target),
    scheduleSave: (domains) =>
      scheduleSave(owner[floorCollectionOperationsContext].scheduling, domains)
  })
}

export function getFloorGroupOperations(
  owner: FloorCollectionOperations
): FloorGroupPersistenceOperations {
  owner[floorCollectionOperationsContext].runtime.projectGroupOperations ??=
    new FloorGroupPersistenceOperations({
      state: owner[floorCollectionOperationsContext].runtime.state,
      scheduleSave: (domains) =>
        scheduleSave(owner[floorCollectionOperationsContext].scheduling, domains),
      removeWorkspaceLineageForRemovedFolder: (folderWorkspaceId) =>
        removeWorkspaceLineageForRemovedFolder(
          owner[floorCollectionOperationsContext].metadata,
          folderWorkspaceId
        ),
      pruneMobileClientTabSelections: (matchesWorktreeId) =>
        pruneMobileClientTabSelections(
          owner[floorCollectionOperationsContext].repos,
          matchesWorktreeId
        )
    })
  return owner[floorCollectionOperationsContext].runtime.projectGroupOperations
}

export function getFolderWorkspaceOperations(
  owner: FloorCollectionOperations
): FolderWorkspacePersistenceOperations {
  owner[floorCollectionOperationsContext].runtime.folderWorkspaceOperations ??=
    new FolderWorkspacePersistenceOperations({
      state: owner[floorCollectionOperationsContext].runtime.state,
      scheduleSave: (domains, options) =>
        scheduleSave(
          owner[floorCollectionOperationsContext].scheduling,
          domains,
          undefined,
          undefined,
          options
        ),
      removeWorkspaceLineageForRemovedFolder: (folderWorkspaceId) =>
        removeWorkspaceLineageForRemovedFolder(
          owner[floorCollectionOperationsContext].metadata,
          folderWorkspaceId
        ),
      pruneMobileClientTabSelections: (matchesWorktreeId) =>
        pruneMobileClientTabSelections(
          owner[floorCollectionOperationsContext].repos,
          matchesWorktreeId
        ),
      hydrateRepo: (repo) => hydrateRepo(owner[floorCollectionOperationsContext].repos, repo)
    })
  return owner[floorCollectionOperationsContext].runtime.folderWorkspaceOperations
}
