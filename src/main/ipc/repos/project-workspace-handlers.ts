import fs from 'node:fs/promises'
import path from 'node:path'
import { ipcMain, type BrowserWindow } from 'electron'
import type { Store } from '../../persistence/loading-store/store'
import type { Floor, FloorCreateArgs } from '../../../shared/project/project-types'
import type { FloorSecretDeclaration } from '../../../shared/project/project-config-types'
import type { FloorSecretBindingSummary } from '../../../shared/project/secrets/project-secret-types'
import type { MultiRepoWorkspaceStatusSnapshot } from '../../../shared/project/source-control/multi-repo-source-control-types'
import {
  getHostFloorSecretBindingStore,
  type FloorSecretsReadinessSummary,
  type SetFloorSecretBindingInput
} from '../../credentials/project-secrets/host-project-secret-binding-store'
import {
  normalizeGitRemoteUrl,
  type GitRemoteIdentity
} from '../../../shared/git/remotes/git-remote-identity'
import {
  collectAuthorizedMultiRepoStatus,
  type MultiRepoStatusRequest
} from '../../runtime/workspaces/source-control/task-folder-workspace-status'
import { runTaskFolderGit } from '../../runtime/workspaces/task-folder/task-folder-git'
import {
  commitCompanionMember,
  getCompanionFileDiff,
  pushCompanionMember
} from '../../runtime/workspaces/task-folder/project-worktree-companion-actions'
import { notifyReposChanged } from './repos-changed-notification'

export function registerFloorWorkspaceHandlers(mainWindow: BrowserWindow, store: Store): void {
  const secretStore = getHostFloorSecretBindingStore()

  ipcMain.handle('projects:create', (_event, args: FloorCreateArgs): Floor => {
    const floor = store.createProject(args)
    notifyReposChanged(mainWindow)
    return floor
  })

  ipcMain.handle(
    'projects:deleteStandalone',
    (_event, args: { projectId: string }): Floor | null => {
      const removed = store.deleteStandaloneProject({ projectId: args.projectId })
      if (removed) {
        notifyReposChanged(mainWindow)
      }
      return removed
    }
  )

  ipcMain.handle(
    'projects:getMultiRepoStatus',
    (_event, args: MultiRepoStatusRequest): Promise<MultiRepoWorkspaceStatusSnapshot> =>
      collectAuthorizedMultiRepoStatus(store, args)
  )

  ipcMain.handle(
    'projects:listSecretBindings',
    (_event, args: { projectId: string }): Promise<FloorSecretBindingSummary[]> => {
      return secretStore.listSummaries(args.projectId)
    }
  )

  ipcMain.handle(
    'projects:setSecretBinding',
    (_event, args: SetFloorSecretBindingInput): Promise<FloorSecretBindingSummary> => {
      const floor = store.getProjects().find((entry) => entry.id === args.projectId)
      return secretStore.setBinding(args, floor?.config?.secretConnectors ?? {})
    }
  )

  ipcMain.handle(
    'projects:deleteSecretBinding',
    (_event, args: { projectId: string; name: string }): Promise<boolean> => {
      return secretStore.deleteBinding(args.projectId, args.name)
    }
  )

  ipcMain.handle(
    'projects:probeMemberPath',
    async (
      _event,
      args: { path: string }
    ): Promise<{
      path: string
      displayName: string
      kind: 'git' | 'folder'
      gitRemoteIdentity?: GitRemoteIdentity
    }> => {
      const targetPath = path.resolve(args.path)
      let kind: 'git' | 'folder' = 'folder'
      let gitRemoteIdentity: GitRemoteIdentity | undefined
      try {
        const gitStat = await fs.lstat(path.join(targetPath, '.git'))
        if (gitStat.isSymbolicLink() || (!gitStat.isDirectory() && !gitStat.isFile())) {
          throw new Error('Not a real git marker')
        }
        kind = 'git'
        const remoteUrl = (
          await runTaskFolderGit(targetPath, ['config', '--get', 'remote.origin.url']).catch(
            () => ''
          )
        ).trim()
        const canonicalKey = remoteUrl ? normalizeGitRemoteUrl(remoteUrl) : null
        if (canonicalKey) {
          gitRemoteIdentity = { canonicalKey, remoteName: 'origin', remoteUrl }
        }
      } catch {
        kind = 'folder'
      }
      return {
        path: targetPath,
        displayName: path.basename(targetPath) || targetPath,
        kind,
        ...(gitRemoteIdentity ? { gitRemoteIdentity } : {})
      }
    }
  )

  ipcMain.handle(
    'projects:checkSecretsReadiness',
    (
      _event,
      args: { projectId: string; declarations: FloorSecretDeclaration[]; fresh?: boolean }
    ): Promise<FloorSecretsReadinessSummary> => {
      const floor = store.getProjects().find((entry) => entry.id === args.projectId)
      return secretStore.checkReadiness({
        ...args,
        connectors: floor?.config?.secretConnectors
      })
    }
  )

  ipcMain.handle(
    'projects:commitCompanionMember',
    (
      _event,
      args: {
        worktreeId: string
        memberRootPath: string
        message: string
        stageAllIfIndexEmpty?: boolean
      }
    ): Promise<{ commitHash: string; committedStagedOnly: boolean }> => {
      return commitCompanionMember({ store, ...args })
    }
  )

  ipcMain.handle(
    'projects:pushCompanionMember',
    (
      _event,
      args: { worktreeId: string; memberRootPath: string }
    ): Promise<{ branch: string; remote: string; compareUrl: string | null }> => {
      return pushCompanionMember({ store, ...args })
    }
  )

  ipcMain.handle(
    'projects:getCompanionFileDiff',
    (
      _event,
      args: {
        worktreeId: string
        memberRootPath: string
        filePath: string
        untracked?: boolean
      }
    ): Promise<{ diff: string }> => {
      return getCompanionFileDiff({ store, ...args })
    }
  )
}
