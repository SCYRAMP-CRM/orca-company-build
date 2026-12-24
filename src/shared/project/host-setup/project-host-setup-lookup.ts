import { getRepoExecutionHostId } from '../../execution-host/execution-host'
import type { FloorHostSetup } from '../project-types'
import type { Repo } from '../../repository/repo-types'
import type { WorktreeMeta } from '../../worktree/meta-types'
import { projectHostSetupProjectionFromRepos } from './project-host-setup-projection'

export function getFloorHostSetupForRepo(
  setups: readonly FloorHostSetup[],
  repo: Repo
): FloorHostSetup {
  // A repo id can exist on multiple hosts; the host-qualified setup is authoritative.
  const executionHostId = getRepoExecutionHostId(repo)
  return (
    setups.find((setup) => setup.repoId === repo.id && setup.hostId === executionHostId) ??
    setups.find((setup) => setup.repoId === repo.id) ??
    projectHostSetupProjectionFromRepos([repo]).setups[0]
  )
}

export function getFloorHostSetupWorktreeMeta(
  setups: readonly FloorHostSetup[],
  repo: Repo
): Pick<WorktreeMeta, 'projectId' | 'hostId' | 'projectHostSetupId'> {
  const setup = getFloorHostSetupForRepo(setups, repo)
  return {
    projectId: setup.projectId,
    hostId: setup.hostId,
    projectHostSetupId: setup.id
  }
}
