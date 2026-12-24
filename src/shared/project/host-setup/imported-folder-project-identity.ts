import {
  GIT_REMOTE_PROJECT_ID_PREFIX,
  getGitRemoteProviderIdentity,
  getFloorIdForProviderIdentity,
  getFloorIdentityKey,
  isHostLocalFloorId
} from './project-host-setup-projection'
import type { FloorProviderIdentity } from '../project-types'
import type { Repo } from '../../repository/repo-types'

function sameOwnerAndRepo(left: FloorProviderIdentity, right: FloorProviderIdentity): boolean {
  return (
    left.owner.toLowerCase() === right.owner.toLowerCase() &&
    left.repo.toLowerCase() === right.repo.toLowerCase()
  )
}

/** Stamping upstream is sound only without a usable GitHub remote; a different repository would be silently assigned to the wrong project (#30663). */
export function assertImportedFolderRemoteMatchesFloor(
  folder: Pick<Repo, 'gitRemoteIdentity'>,
  floorIdentity: FloorProviderIdentity
): void {
  const folderIdentity = getGitRemoteProviderIdentity(folder)
  // Host mismatches cannot disprove identity: SSH aliases such as github-work may resolve to the project’s host.
  if (!folderIdentity || sameOwnerAndRepo(folderIdentity, floorIdentity)) {
    return
  }
  const remoteName = folder.gitRemoteIdentity?.remoteName ?? 'origin'
  throw new Error(
    `Imported folder does not match the selected project: its Git remote "${remoteName}" points at ${folderIdentity.owner}/${folderIdentity.repo}, not ${floorIdentity.owner}/${floorIdentity.repo}. Choose the project that matches this folder. If the folder is a fork, add the project's repository as its "upstream" remote; if the repository was renamed, update the folder's remote URL.`
  )
}

/** Supply missing project links: GitHub projects stamp upstream; remote-keyed projects record matching remotes not yet probed after cloning. */
export function resolveImportedFolderFloorLink(
  folder: Pick<Repo, 'id' | 'upstream' | 'repoIcon' | 'gitRemoteIdentity'>,
  floorId: string,
  providerIdentity: FloorProviderIdentity | undefined
): Pick<Repo, 'upstream'> | Pick<Repo, 'gitRemoteIdentity'> {
  if (providerIdentity && getFloorIdForProviderIdentity(providerIdentity) === floorId) {
    assertImportedFolderRemoteMatchesFloor(folder, providerIdentity)
    return {
      upstream: {
        owner: providerIdentity.owner,
        repo: providerIdentity.repo,
        ...(providerIdentity.host ? { host: providerIdentity.host } : {})
      }
    }
  }
  const remote = folder.gitRemoteIdentity
  if (
    remote &&
    // Why exact: SSH and HTTPS forms already share a canonical key, and projection keys on it.
    `${GIT_REMOTE_PROJECT_ID_PREFIX}${remote.canonicalKey}` === floorId
  ) {
    return { gitRemoteIdentity: remote }
  }
  const folderFloorId = getFloorIdentityKey(folder)
  // Host-local or identical ids give the caller no better project to choose.
  if (isHostLocalFloorId(folderFloorId) || folderFloorId === floorId) {
    throw new Error('Imported folder does not match the selected project identity.')
  }
  throw new Error(
    `Imported folder resolves to project "${folderFloorId}", not the selected project "${floorId}".`
  )
}
