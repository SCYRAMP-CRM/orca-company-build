import type { Repo } from '../../../../shared/repository/repo-types'
import type { FloorRuntimeResolutionStore } from '../../../workspaces/execution-host/local-project-runtime-resolution'
import type { GitWorktreeInfo } from '../../../../shared/worktree/types'
import type { WorktreeRemovalRoute } from '../../../workspaces/removal/worktree-removal-execution-host-route'
import type { LocalFloorWorktreeGitOptions } from '../../../workspaces/execution-host/project-runtime-git-options'
import { getLocalFloorWorktreeGitOptions } from '../../../workspaces/execution-host/project-runtime-git-options'
import { listWorktreesStrict } from '../../../git/worktrees/catalog/worktree-listing'

/** Require a validated local removal route before listing, preventing reads before non-local hosts are refused. */
export async function listWorktreesOnRemovalRoute(
  _route: WorktreeRemovalRoute,
  repo: Repo,
  store: FloorRuntimeResolutionStore
): Promise<{
  localWorktreeGitOptions: LocalFloorWorktreeGitOptions
  registeredWorktrees: GitWorktreeInfo[]
}> {
  const localWorktreeGitOptions = getLocalFloorWorktreeGitOptions(store, repo)
  return {
    localWorktreeGitOptions,
    registeredWorktrees: Object.keys(localWorktreeGitOptions).length
      ? await listWorktreesStrict(repo.path, localWorktreeGitOptions)
      : await listWorktreesStrict(repo.path)
  }
}
