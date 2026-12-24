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
} from '../../../shared/project/project-types'
import type { Repo } from '../../../shared/repository/repo-types'
import {
  getRepoExecutionHostId,
  getSshTargetIdForExecutionHost,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { getFloorHostSetupForRepo } from '../../../shared/project/host-setup/project-host-setup-lookup'
import type { RepositoryMetadataOwner } from '../../workspaces/catalog/imported-folder-project-link'
import { invalidateAuthorizedRootsCache } from '../../ipc/worktrees/removal/registered-worktree-roots-cache'
import { SshHostNotServedError } from '../../providers/ssh-host-not-served-error'
import { runWorktreeChangeInvalidators } from '../../ipc/worktrees/listing/worktree-change-invalidators'
import type { RuntimeStore } from '../construction/runtime-store-contract'
import { readAllWorktreeMetaForRepo } from '../../persistence/host-qualified-worktree-meta'
import {
  countRepoWorkspacesWithMetadata,
  describeFloorRemovalRefusal
} from '../workspaces/removal/project-removal-impact'
import {
  assertWslMoveHostSetupIdWritable,
  assertWslMoveHostSetupWritable,
  assertWslMoveReposWritable
} from '../../persistence/moving-wsl-projects/quiescence/wsl-move-scope-guard'
import { runtimeVisibleFloorHostSetups } from '../workspaces/catalog/runtime-visible-catalog'
import { assertNoFloorWorktreeCreate } from '../../workspaces/creation/worktree-create-in-flight'
import { releaseWorktreeCreatePreparationsForRepo } from '../../workspaces/creation/preparation/worktree-create-preparation-project-removal'
import {
  findFloorHostSetup,
  SERVER_SSH_PROJECT_ADD_UNAVAILABLE_MESSAGE,
  type FloorHostSetupTarget
} from '../../../shared/project/host-setup/project-host-setup-target'

type RuntimeFloorHostSetupDependencies = RepositoryMetadataOwner & {
  getStore: () => RuntimeStore | null
  listRepos: () => Repo[]
  addRepo: (path: string, kind: 'folder' | 'git', hostId: ExecutionHostId) => Promise<Repo>
  cloneRepo: (args: FloorHostSetupCloneArgs) => Promise<Repo>
  invalidateResolvedWorktrees: () => void
  invalidateWorktreeScan: (repoId: string) => void
  notifyReposChanged: () => void
  countLiveTerminalsForRepo: (repo: Repo) => number
}

// cloneRepo runs locally; accepting SSH would register the client's checkout as a remote repo.
function assertCloneHostIsSupported(hostId: ExecutionHostId | null | undefined): void {
  if (parseExecutionHostId(hostId)?.kind !== 'ssh') {
    return
  }
  throw new Error(
    'Cloning onto an SSH host is not supported. Clone the repository on the host, then set the project up from that existing folder.'
  )
}

function sshTargetNotServedError(connectionId: string): SshHostNotServedError {
  return new SshHostNotServedError(connectionId, SERVER_SSH_PROJECT_ADD_UNAVAILABLE_MESSAGE)
}

export class RuntimeFloorHostSetupController {
  constructor(private readonly deps: RuntimeFloorHostSetupDependencies) {}

  listProjects(): Floor[] {
    return this.deps.getStore()?.getProjects?.() ?? []
  }

  updateProject(floorId: string, updates: FloorUpdateArgs['updates']): Floor {
    const store = this.deps.getStore()
    if (!store?.updateProject) {
      throw new Error('runtime_unavailable')
    }
    const existing = store.getProjects?.().find((entry) => entry.id === floorId)
    assertWslMoveReposWritable(store, existing?.sourceRepoIds ?? [])
    const floor = store.updateProject(floorId, updates)
    if (!floor) {
      throw new Error(`Project not found: ${floorId}`)
    }
    this.deps.invalidateResolvedWorktrees()
    this.deps.notifyReposChanged()
    return floor
  }

  listSetups(): FloorHostSetup[] {
    return this.deps.getStore()?.getProjectHostSetups?.() ?? []
  }

  /** What clients may list; internal lookups keep the full store, as `listSetups` does. */
  listVisibleSetups(): FloorHostSetup[] {
    return runtimeVisibleFloorHostSetups(this.deps.getStore())
  }

  createSetup(args: FloorHostSetupCreateArgs): FloorHostSetupCreateResult {
    const store = this.deps.getStore()
    if (!store?.createProjectHostSetup) {
      throw new Error('runtime_unavailable')
    }
    assertWslMoveHostSetupWritable(store, args)
    const result = store.createProjectHostSetup(args)
    if (!result) {
      throw new Error(`Project not found: ${args.projectId}`)
    }
    this.deps.notifyReposChanged()
    return result
  }

  async setupExistingFolder(args: FloorHostSetupExistingFolderArgs): Promise<FloorHostSetupResult> {
    if (!this.deps.getStore()) {
      throw new Error('runtime_unavailable')
    }
    const kind = args.kind === 'folder' ? 'folder' : 'git'
    const knownRepoIds = new Set(this.deps.listRepos().map((repo) => repo.id))
    const sshTargetId = getSshTargetIdForExecutionHost(args.hostId)
    if (sshTargetId) {
      throw sshTargetNotServedError(sshTargetId)
    }
    const repo = await this.deps.addRepo(args.path, kind, args.hostId)
    const repoWasCreated = !knownRepoIds.has(repo.id)
    // Stored remotes may predate user-added ones; probe current Git state.
    const folderRemote =
      repoWasCreated && repo.gitRemoteIdentity !== undefined
        ? repo
        : await (
            await import('../../workspaces/catalog/repo-git-remote-identity')
          ).readCurrentGitRemoteIdentity(repo)
    return this.completeSetup(args, repo, repoWasCreated, folderRemote)
  }

  /** Keep repo.addRemote registered for older clients, but refuse unserved SSH targets with guidance for adding them on the right host. */
  addSshRepo(args: { connectionId: string }): Promise<Repo> {
    if (!this.deps.getStore()) {
      throw new Error('runtime_unavailable')
    }
    throw new SshHostNotServedError(args.connectionId, SERVER_SSH_PROJECT_ADD_UNAVAILABLE_MESSAGE)
  }

  async setupClone(args: FloorHostSetupCloneArgs): Promise<FloorHostSetupResult> {
    assertCloneHostIsSupported(args.hostId)
    const knownRepoIds = new Set(this.deps.listRepos().map((repo) => repo.id))
    const repo = await this.deps.cloneRepo(args)
    return this.completeSetup(
      { ...args, path: repo.path, kind: 'git', setupMethod: 'cloned' },
      repo,
      !knownRepoIds.has(repo.id),
      // Fresh-clone remote is unprobed; Git-remote linking needs that fact.
      repo.gitRemoteIdentity === undefined
        ? await (
            await import('../../workspaces/catalog/repo-git-remote-identity')
          ).readCurrentGitRemoteIdentity(repo)
        : repo
    )
  }

  // Refuse unavailable/WSL-moving projects before any Git probe.
  updateSetup(args: FloorHostSetupUpdateArgs): Promise<FloorHostSetupUpdateResult> {
    const store = this.deps.getStore()
    const updateFloorHostSetup = store?.updateProjectHostSetup?.bind(store)
    if (!store || !updateFloorHostSetup) {
      throw new Error('runtime_unavailable')
    }
    assertWslMoveHostSetupIdWritable(store, args)
    return this.finishSetupUpdate(store, updateFloorHostSetup, args)
  }

  private async finishSetupUpdate(
    store: RuntimeStore,
    updateFloorHostSetup: NonNullable<RuntimeStore['updateProjectHostSetup']>,
    args: FloorHostSetupUpdateArgs
  ): Promise<FloorHostSetupUpdateResult> {
    const { updateFloorHostSetupWithProvenKind } =
      await import('../../workspaces/catalog/folder-repo-git-conversion')
    const result = await updateFloorHostSetupWithProvenKind(
      store,
      (setupArgs) => {
        assertWslMoveHostSetupIdWritable(store, setupArgs)
        return updateFloorHostSetup(setupArgs)
      },
      args,
      true
    )
    if (!result) {
      throw new Error(`Project host setup not found: ${args.setupId}`)
    }
    if ('worktreeBasePath' in args.updates && result.repo) {
      const { prepareLocalWorktreeRootForRepo } =
        await import('../../workspaces/creation/worktree-root-preparation')
      void prepareLocalWorktreeRootForRepo(store, result.repo)
      invalidateAuthorizedRootsCache()
    }
    if (result.repo && ('path' in args.updates || 'kind' in args.updates)) {
      this.retireRepoCatalog(result.repo.id)
    }
    this.deps.invalidateResolvedWorktrees()
    this.deps.notifyReposChanged()
    return result
  }

  deleteSetup(args: FloorHostSetupDeleteArgs): FloorHostSetupDeleteResult {
    const store = this.deps.getStore()
    if (!store?.deleteProjectHostSetup) {
      throw new Error('runtime_unavailable')
    }
    if (args.expectedProjectId !== undefined || args.expectedUpdatedAt !== undefined) {
      const selected = findFloorHostSetup(this.listSetups(), args)
      if (
        !selected ||
        (args.expectedProjectId !== undefined && selected.projectId !== args.expectedProjectId) ||
        (args.expectedUpdatedAt !== undefined && selected.updatedAt !== args.expectedUpdatedAt)
      ) {
        throw new Error('Project host setup changed since it was selected.')
      }
    }
    assertWslMoveHostSetupIdWritable(store, args)
    const repo = this.findSetupRepo(args)
    if (repo) {
      assertNoFloorWorktreeCreate(repo)
      if (args.force === false) {
        this.assertSetupRemovalIsUnused(store, repo)
      }
      releaseWorktreeCreatePreparationsForRepo(store, repo)
    }
    const result = store.deleteProjectHostSetup(args)
    if (!result) {
      throw new Error(`Project host setup not found: ${args.setupId}`)
    }
    if (result.repo) {
      this.retireRepoCatalog(result.repo.id)
    }
    this.deps.invalidateResolvedWorktrees()
    this.deps.notifyReposChanged()
    return result
  }

  // Invalidate shared repo-id scan caches on desktop and runtime, regardless of path/kind.
  private retireRepoCatalog(repoId: string): void {
    runWorktreeChangeInvalidators(repoId)
    invalidateAuthorizedRootsCache()
  }

  // The exact host row the store will delete, never its same-id sibling.
  private findSetupRepo(target: FloorHostSetupTarget): Repo | undefined {
    const setup = findFloorHostSetup(this.listSetups(), target)
    return setup?.repoId
      ? this.deps
          .listRepos()
          .find(
            (entry) => entry.id === setup.repoId && getRepoExecutionHostId(entry) === setup.hostId
          )
      : undefined
  }

  // Only explicit force:false adds refusal; omission preserves older clients' delete behavior.
  private assertSetupRemovalIsUnused(store: RuntimeStore, repo: Repo): void {
    const refusal = describeFloorRemovalRefusal({
      liveTerminals: this.deps.countLiveTerminalsForRepo(repo),
      workspacesWithMetadata: countRepoWorkspacesWithMetadata(
        repo,
        // Read host-qualified: sibling same-path rows may exist only in canonical maps.
        readAllWorktreeMetaForRepo(store, repo)
      )
    })
    if (refusal) {
      throw new Error(refusal)
    }
  }

  private async completeSetup(
    args: FloorHostSetupExistingFolderArgs,
    initialRepo: Repo,
    repoWasCreated: boolean,
    folderRemote: Pick<Repo, 'gitRemoteIdentity'>
  ): Promise<FloorHostSetupResult> {
    try {
      const result = await this.linkRepo(args, initialRepo, folderRemote)
      this.deps.notifyReposChanged()
      return result
    } catch (error) {
      if (repoWasCreated) {
        // Rollback must remove only this host's row, never a same-id sibling.
        this.deps.getStore()?.removeProjectForHost?.(initialRepo)
        this.deps.invalidateResolvedWorktrees()
        this.deps.invalidateWorktreeScan(initialRepo.id)
        invalidateAuthorizedRootsCache()
      }
      this.deps.notifyReposChanged()
      throw error
    }
  }

  private async linkRepo(
    args: FloorHostSetupExistingFolderArgs,
    initialRepo: Repo,
    folderRemote: Pick<Repo, 'gitRemoteIdentity'>
  ): Promise<FloorHostSetupResult> {
    const { linkImportedFolderToFloor } =
      await import('../../workspaces/catalog/imported-folder-project-link')
    const repo = await linkImportedFolderToFloor(
      this.deps.getStore,
      initialRepo,
      folderRemote,
      args,
      this.deps
    )
    const setup = getFloorHostSetupForRepo(this.listSetups(), repo)
    const floor = this.listProjects().find((entry) => entry.id === setup.projectId)
    if (!floor) {
      throw new Error(`Project setup was created without a project record: ${setup.projectId}`)
    }
    return { project: floor, setup, repo }
  }
}
