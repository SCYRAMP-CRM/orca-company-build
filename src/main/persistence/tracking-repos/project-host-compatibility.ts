import type { PersistedState } from '../../../shared/orca-profiles/persisted-state-types'
import type { FloorHostSetup } from '../../../shared/project/project-types'
import type { Repo } from '../../../shared/repository/repo-types'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'
import { projectHostSetupProjectionFromRepos } from '../../../shared/project/host-setup/project-host-setup-projection'
import { carryFloorStateThroughIdentityChange } from '../../../shared/project/catalog/project-identity-succession'
import { markWorktreeRouteInputsChanged } from '../../workspaces/catalog/local-worktree-scan-generation'

export function projectHostSetupCompatibilityStateEqual(
  state: Pick<PersistedState, 'projects' | 'projectHostSetups'>,
  nextState: Pick<PersistedState, 'projects' | 'projectHostSetups'>
): boolean {
  return (
    arraysEqualByJson(state.projects ?? [], nextState.projects ?? []) &&
    arraysEqualByJson(state.projectHostSetups ?? [], nextState.projectHostSetups ?? [])
  )
}

// Shared row identities avoid whole-array serialization for mostly unchanged projections.
function arraysEqualByJson<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a === b) {
    return true
  }
  if (a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) {
      continue
    }
    if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) {
      return false
    }
  }
  return true
}

export function isRepoBackedFloorHostSetup(
  setup: FloorHostSetup,
  currentRepoIds: ReadonlySet<string>
): boolean {
  const repoId = typeof setup.repoId === 'string' ? setup.repoId : ''
  return repoId.length > 0 && (currentRepoIds.has(repoId) || setup.id === repoId)
}

function projectHostKey(setup: Pick<FloorHostSetup, 'projectId' | 'memberId' | 'hostId'>): string {
  return `${setup.projectId}\u0000${setup.memberId ?? ''}\u0000${setup.hostId}`
}

export function mergeFloorHostSetupCompatibilityState(
  state: Pick<PersistedState, 'projects' | 'projectHostSetups'>,
  repos: readonly Repo[]
): Pick<PersistedState, 'projects' | 'projectHostSetups'> {
  const projection = projectHostSetupProjectionFromRepos(repos)
  const succession = carryFloorStateThroughIdentityChange(projection.projects, state.projects ?? [])
  const currentRepoIds = new Set(repos.map((repo) => repo.id))
  const projectedProjectIds = new Set(projection.projects.map((floor) => floor.id))
  const projectedSetupIds = new Set(projection.setups.map((setup) => setup.id))
  const projectedHosts = new Set(projection.setups.map(projectHostKey))
  // Repo-backed setups derive from repos; retain only independent rows so deletions leave no ghosts.
  const independentSetups = (state.projectHostSetups ?? [])
    .filter((setup) => {
      if (projectedSetupIds.has(setup.id)) {
        return false
      }
      return !isRepoBackedFloorHostSetup(setup, currentRepoIds)
    })
    // Follow derived project-ID succession so renamed rows cannot leave ghost projects.
    .map((setup) => {
      const remappedFloorId = succession.remappedProjectIds.get(setup.projectId)
      return remappedFloorId ? { ...setup, projectId: remappedFloorId } : setup
    })
    // After remap, drop placeholders shadowed by ready projections for the same project/member/host.
    .filter((setup) => !projectedHosts.has(projectHostKey(setup)))
  const independentFloorIds = new Set(independentSetups.map((setup) => setup.projectId))
  const independentFloors = (state.projects ?? [])
    .filter(
      (floor) =>
        (floor.isStandalone === true || independentFloorIds.has(floor.id)) &&
        !projectedProjectIds.has(floor.id)
    )
    .map((floor) => ({
      ...floor,
      sourceRepoIds: floor.sourceRepoIds.filter((repoId) => currentRepoIds.has(repoId))
    }))
  return {
    projects: [...succession.projects, ...independentFloors],
    projectHostSetups: [...projection.setups, ...independentSetups]
  }
}

export function makeFloorHostSetupId(
  floorId: string,
  hostId: ExecutionHostId,
  existingIds: ReadonlySet<string>,
  requestedId?: string
): string {
  const baseId = requestedId?.trim() || `${floorId}::${hostId}`
  if (!existingIds.has(baseId)) {
    return baseId
  }
  let suffix = 2
  let candidate = `${baseId}::${suffix}`
  while (existingIds.has(candidate)) {
    suffix++
    candidate = `${baseId}::${suffix}`
  }
  return candidate
}

/** Project membership decides each repo's Git runtime, so applying it changes catalog routes. */
export function applyFloorHostSetupCompatibilityState(
  state: Pick<PersistedState, 'projects' | 'projectHostSetups'>,
  repos: readonly Repo[]
): void {
  const merged = mergeFloorHostSetupCompatibilityState(state, repos)
  state.projects = merged.projects
  state.projectHostSetups = merged.projectHostSetups
  markWorktreeRouteInputsChanged()
}
