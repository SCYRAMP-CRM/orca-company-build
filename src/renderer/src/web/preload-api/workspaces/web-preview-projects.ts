import type { RepositoryApi } from '../../../../../preload/api/projects/repository-api'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { DetectedWorktreeListResult } from '../../../../../shared/worktree/types'
import type { DirEntry } from '../../../../../shared/file-listing/directory-entry'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { DEFAULT_REPO_BADGE_COLOR } from '../../../../../shared/repository/appearance/repo-badge-color'
import { repoCreateFailure } from '../../../../../shared/repository/creation/repo-create-failure-copy'
import { getRepoMainWorktreeId } from '../../../../../shared/worktree/id'
import { readJson, writeJson } from '../web-storage'
import { WEB_PREVIEW_PROJECTS_PATH } from '../../web-local-preview'
import { translate } from '@/i18n/i18n'
import { crmAccountStorageScope, scopedCrmStorageKey } from '../../routes/crm-account-storage'

const PROJECTS_DIRECTORY = 'orca-preview-projects'
const PROJECTS_KEY = 'orca.web.previewProjects.v1'

function listFloors(): Repo[] {
  const { repos } = readJson<{ repos: Repo[] }>(PROJECTS_KEY, { repos: [] })
  return Array.isArray(repos) ? repos : []
}

function saveFloors(repos: Repo[]): void {
  writeJson(PROJECTS_KEY, { repos })
}

async function projectsDirectory(): Promise<FileSystemDirectoryHandle> {
  const storage = await navigator.storage.getDirectory()
  const scope = crmAccountStorageScope()
  return storage.getDirectoryHandle(scope ? `${PROJECTS_DIRECTORY}-${scope}` : PROJECTS_DIRECTORY, {
    create: true
  })
}

function withFloorCatalogLock<T>(action: () => Promise<T>): Promise<T> {
  return navigator.locks.request(scopedCrmStorageKey(PROJECTS_KEY), action)
}

export const webPreviewFloorsApi: Pick<
  RepositoryApi,
  'list' | 'create' | 'getDefaultCreateProjectParent' | 'removeForHost' | 'onChanged'
> = {
  list: async () => listFloors(),
  getDefaultCreateProjectParent: async () => WEB_PREVIEW_PROJECTS_PATH,
  create: async ({ name, kind, parentPath }) => {
    const displayName = name.trim()
    if (!displayName) {
      return repoCreateFailure('nameEmpty')
    }
    if (
      displayName === '.' ||
      displayName === '..' ||
      /[/\\]/u.test(displayName) ||
      Array.from(displayName).some((char) => char.charCodeAt(0) < 32)
    ) {
      return repoCreateFailure('nameInvalid')
    }
    if (kind !== 'folder' || parentPath !== WEB_PREVIEW_PROJECTS_PATH) {
      return {
        error: translate(
          'auto.web.previewProject.folderOnly',
          'The browser preview creates folder floors in this browser.'
        )
      }
    }
    return withFloorCatalogLock(async () => {
      const repos = listFloors()
      const existing = repos.find((repo) => repo.displayName === displayName)
      if (existing) {
        return { repo: existing }
      }

      const id = createNonSecureContextUuid()
      const repo: Repo = {
        id,
        kind: 'folder',
        path: `${WEB_PREVIEW_PROJECTS_PATH}/${id}`,
        displayName,
        badgeColor: DEFAULT_REPO_BADGE_COLOR,
        addedAt: Date.now(),
        executionHostId: LOCAL_EXECUTION_HOST_ID
      }
      const directory = await projectsDirectory()
      await directory.getDirectoryHandle(id, { create: true })
      try {
        saveFloors([...repos, repo])
      } catch (error) {
        await directory.removeEntry(id).catch(() => {})
        throw error
      }
      return { repo }
    })
  },
  removeForHost: async ({ repoId, hostId }) => {
    if (hostId !== LOCAL_EXECUTION_HOST_ID) {
      throw new Error('The browser preview can only remove its own projects.')
    }
    await withFloorCatalogLock(async () => {
      saveFloors(listFloors().filter((repo) => repo.id !== repoId))
    })
  },
  onChanged: (callback) => {
    const onStorage = (event: StorageEvent): void => {
      if (event.key === scopedCrmStorageKey(PROJECTS_KEY)) {
        callback()
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }
}

export function listWebPreviewFloorWorktrees(repoId: string): DetectedWorktreeListResult {
  const repo = listFloors().find((entry) => entry.id === repoId)
  return {
    repoId,
    repoKind: 'folder',
    authoritative: true,
    source: 'metadata-fallback',
    worktrees: repo
      ? [
          {
            id: getRepoMainWorktreeId(repo),
            repoId,
            instanceId: repo.id,
            hostId: LOCAL_EXECUTION_HOST_ID,
            path: repo.path,
            displayName: repo.displayName,
            comment: '',
            head: '',
            branch: '',
            isBare: false,
            isMainWorktree: true,
            linkedIssue: null,
            linkedPR: null,
            linkedLinearIssue: null,
            isArchived: false,
            isUnread: false,
            isPinned: false,
            sortOrder: 0,
            createdAt: repo.addedAt,
            lastActivityAt: repo.addedAt,
            ownership: 'orca-managed',
            selectedCheckout: true,
            visible: true
          }
        ]
      : []
  }
}

export async function listWebPreviewFloorDirectory(path: string): Promise<DirEntry[]> {
  const repo = listFloors().find((entry) => entry.path === path)
  if (!repo) {
    throw new Error('Browser project folder not found.')
  }
  const root = await projectsDirectory()
  const directory = await root.getDirectoryHandle(repo.id)
  const entries: DirEntry[] = []
  for await (const entry of directory.values()) {
    entries.push({ name: entry.name, isDirectory: entry.kind === 'directory', isSymlink: false })
  }
  return entries
}
