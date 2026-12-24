import { type BrowserWindow, ipcMain } from 'electron'
import type { Store } from '../../persistence/loading-store/store'
import type { Repo } from '../../../shared/repository/repo-types'
import type {
  FloorHostSetupCreateArgs,
  FloorHostSetupCreateResult,
  FloorHostSetupDeleteArgs,
  FloorHostSetupDeleteResult,
  FloorHostSetupExistingFolderArgs,
  FloorHostSetupResult,
  FloorHostSetupUpdateArgs,
  FloorHostSetupUpdateResult
} from '../../../shared/project/project-types'
import { getFloorHostSetupForRepo } from '../../../shared/project/host-setup/project-host-setup-lookup'
import {
  linkImportedFolderToFloor,
  type RepositoryMetadataOwner
} from '../../workspaces/catalog/imported-folder-project-link'
import { readCurrentGitRemoteIdentity } from '../../workspaces/catalog/repo-git-remote-identity'
import {
  getRepoExecutionHostId,
  parseExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { prepareLocalWorktreeRootForRepo } from '../../workspaces/creation/worktree-root-preparation'
import { updateFloorHostSetupWithProvenKind } from '../../workspaces/catalog/folder-repo-git-conversion'
import { invalidateAuthorizedRootsCache } from '../worktrees/removal/registered-worktree-roots-cache'
import { emitRepoAdded } from './repo-added-telemetry'
import { notifyReposChanged } from './repos-changed-notification'
import {
  FloorHostSetupCreateIpcArgs,
  FloorHostSetupDeleteIpcArgs,
  FloorHostSetupExistingFolderIpcArgs,
  FloorHostSetupUpdateIpcArgs,
  parseFloorGroupIpcArgs
} from './repo-ipc-arg-schemas'
import { addLocalRepoFromPath } from './local-repo-registration'
import { sshHostWithoutServerMessage } from '../../../shared/project/host-setup/project-host-setup-target'
import { getSshTargetRegistryStore } from '../../ssh/targets/ssh-target-registry'
import {
  assertWslMoveHostSetupIdWritable,
  assertWslMoveHostSetupWritable
} from '../../persistence/moving-wsl-projects/quiescence/wsl-move-scope-guard'

function buildFloorHostSetupResult(store: Store, repo: Repo): FloorHostSetupResult {
  const setup = getFloorHostSetupForRepo(store.getProjectHostSetups(), repo)
  const floor = store.getProjects().find((entry) => entry.id === setup.projectId)
  if (!floor) {
    throw new Error(`Project setup was created without a project record: ${setup.projectId}`)
  }
  return { project: floor, setup, repo }
}

export function registerFloorHostSetupHandlers(
  mainWindow: BrowserWindow,
  store: Store,
  metadata: RepositoryMetadataOwner,
  ipc: Pick<typeof ipcMain, 'handle'> = ipcMain
): void {
  ipc.handle(
    'projectHostSetups:create',
    (_event, rawArgs: FloorHostSetupCreateArgs): FloorHostSetupCreateResult => {
      const args = parseFloorGroupIpcArgs(
        FloorHostSetupCreateIpcArgs,
        rawArgs,
        'project_host_setup_create_invalid_args'
      )
      assertWslMoveHostSetupWritable(store, args)
      const result = store.createProjectHostSetup(args)
      if (!result) {
        throw new Error(`Project not found: ${args.projectId}`)
      }
      notifyReposChanged(mainWindow)
      return result
    }
  )

  ipc.handle(
    'projectHostSetups:update',
    async (_event, rawArgs: FloorHostSetupUpdateArgs): Promise<FloorHostSetupUpdateResult> => {
      const args = parseFloorGroupIpcArgs(
        FloorHostSetupUpdateIpcArgs,
        rawArgs,
        'project_host_setup_update_invalid_args'
      )
      assertWslMoveHostSetupIdWritable(store, args)
      const result = await updateFloorHostSetupWithProvenKind(
        store,
        (setupArgs) => {
          assertWslMoveHostSetupIdWritable(store, setupArgs)
          return store.updateProjectHostSetup(setupArgs)
        },
        args
      )
      if (!result) {
        throw new Error(`Project host setup not found: ${args.setupId}`)
      }
      if ('worktreeBasePath' in args.updates && result.repo) {
        void prepareLocalWorktreeRootForRepo(store, result.repo)
        invalidateAuthorizedRootsCache()
      }
      notifyReposChanged(mainWindow)
      return result
    }
  )

  ipc.handle(
    'projectHostSetups:delete',
    (_event, rawArgs: FloorHostSetupDeleteArgs): FloorHostSetupDeleteResult => {
      const args = parseFloorGroupIpcArgs(
        FloorHostSetupDeleteIpcArgs,
        rawArgs,
        'project_host_setup_delete_invalid_args'
      )
      assertWslMoveHostSetupIdWritable(store, args)
      const result = store.deleteProjectHostSetup(args)
      if (!result) {
        throw new Error(`Project host setup not found: ${args.setupId}`)
      }
      notifyReposChanged(mainWindow)
      return result
    }
  )

  ipc.handle(
    'projectHostSetups:setupExistingFolder',
    async (_event, rawArgs: FloorHostSetupExistingFolderArgs): Promise<FloorHostSetupResult> => {
      const args = parseFloorGroupIpcArgs(
        FloorHostSetupExistingFolderIpcArgs,
        rawArgs,
        'project_host_setup_invalid_args'
      )
      const parsedHost = parseExecutionHostId(args.hostId)
      if (!parsedHost) {
        throw new Error(`Unsupported host: ${args.hostId}`)
      }
      const result =
        parsedHost.kind === 'local'
          ? await addLocalRepoFromPath(store, args.path, args.kind, undefined, {
              preserveExistingKind: true
            })
          : parsedHost.kind === 'ssh'
            ? {
                error: sshHostWithoutServerMessage(
                  getSshTargetRegistryStore()?.getTarget(parsedHost.targetId)?.label ??
                    parsedHost.targetId
                )
              }
            : {
                error:
                  'Runtime hosts must be set up through the runtime projectHostSetup.setupExistingFolder RPC.'
              }
      if ('error' in result) {
        throw new Error(result.error)
      }
      // Stored remotes may predate changes made in the checkout.
      const folderRemote =
        result.alreadyExisted || result.repo.gitRemoteIdentity === undefined
          ? await readCurrentGitRemoteIdentity(result.repo)
          : result.repo
      let aligned: FloorHostSetupResult
      try {
        const repo = await linkImportedFolderToFloor(
          () => store,
          result.repo,
          folderRemote,
          { ...args, hostId: getRepoExecutionHostId(result.repo) },
          metadata
        )
        aligned = buildFloorHostSetupResult(store, repo)
      } catch (err) {
        // Failed linking must not leave a newly registered repo or authorization root.
        if (!result.alreadyExisted) {
          store.removeProjectForHost(result.repo)
          invalidateAuthorizedRootsCache()
        }
        notifyReposChanged(mainWindow)
        throw err
      }
      invalidateAuthorizedRootsCache()
      notifyReposChanged(mainWindow)
      emitRepoAdded('folder_picker', result.alreadyExisted)
      if (result.alreadyExisted) {
        await prepareLocalWorktreeRootForRepo(store, aligned.repo)
      }
      return aligned
    }
  )
}
