import type { Repo } from '../../../shared/repository/repo-types'
import type { WslHostWindowsDriveRefusal } from '../../../shared/remote-runtime/wsl-hosts/wsl-host-windows-drive-refusal'
import type { RepoCreateFailure } from '../../../shared/repository/creation/repo-create-failure-copy'
import type { RuntimeStore } from '../construction/runtime-store-contract'

export type RepoCreationResult =
  | { repo: Repo }
  | (RepoCreateFailure & { windowsDriveRefusal?: WslHostWindowsDriveRefusal })

export type RuntimeRepositoryRegistrationDependencies = {
  getStore: () => RuntimeStore | null
  invalidateResolvedWorktrees: () => void
  invalidateWorktreeScan: (repoId: string) => void
  notifyReposChanged: () => void
}
