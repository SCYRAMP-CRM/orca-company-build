import type { Floor, FloorHostSetup } from '../project-types'
import type { Repo } from '../../repository/repo-types'
import {
  getFloorIdentityKey,
  projectHostSetupProjectionFromRepos,
  type ProjectHostSetupProjection
} from './project-host-setup-projection'

type NormalizedProjectHostSetupProjection = ProjectHostSetupProjection & {
  changed: boolean
}

function normalizeHydratedProjectHostSetupProjection(
  repos: readonly Repo[],
  floors: readonly Floor[],
  setups: readonly FloorHostSetup[],
  derived: ProjectHostSetupProjection
): NormalizedProjectHostSetupProjection {
  const repoById = new Map(repos.map((repo) => [repo.id, repo]))
  const derivedFloorIds = new Set(derived.projects.map((floor) => floor.id))
  const floorIdByHydratedFloorId = new Map<string, string>()
  let changed = false
  const normalizedSetups = setups.map((setup) => {
    const repo = repoById.get(setup.repoId) ?? repoById.get(setup.id)
    if (!repo) {
      return setup
    }
    const floorId = getFloorIdentityKey(repo)
    if (floorId === setup.projectId || floorId === `repo:${repo.id}`) {
      return setup
    }
    changed = true
    floorIdByHydratedFloorId.set(setup.projectId, floorId)
    return { ...setup, projectId: floorId }
  })
  const normalizedFloors = floors.flatMap((floor) => {
    const floorId = floorIdByHydratedFloorId.get(floor.id)
    if (!floorId || floorId === floor.id) {
      return [floor]
    }
    // Runtime copies may use path-scoped IDs; retain repo-derived canonical projects so VM copies share the user’s bucket.
    if (derivedFloorIds.has(floorId)) {
      changed = true
      return []
    }
    changed = true
    return [{ ...floor, id: floorId }]
  })
  return { projects: normalizedFloors, setups: normalizedSetups, changed }
}

/** `overlay` rows replace `base` rows of the same id; new ids append in overlay order. */
function mergeProjectionRowsById<T extends { id: string }>(
  base: readonly T[],
  overlay: readonly T[]
): T[] {
  const merged = [...base]
  const indexById = new Map(merged.map((entry, index) => [entry.id, index]))
  for (const entry of overlay) {
    const index = indexById.get(entry.id)
    if (index === undefined) {
      indexById.set(entry.id, merged.length)
      merged.push(entry)
    } else {
      merged[index] = entry
    }
  }
  return merged
}

/** Whether some repo has no host setup naming it, by setup repo id or setup id. */
function hasReposWithoutFloorHostSetup(
  repos: readonly Pick<Repo, 'id'>[],
  setups: readonly FloorHostSetup[]
): boolean {
  const repoIds = new Set(repos.map((repo) => repo.id))
  const coveredRepoIds = new Set<string>()
  for (const setup of setups) {
    const repoId = typeof setup.repoId === 'string' ? setup.repoId : ''
    if (repoIds.has(repoId)) {
      coveredRepoIds.add(repoId)
    }
    if (repoIds.has(setup.id)) {
      coveredRepoIds.add(setup.id)
    }
  }
  return repos.length > 0 && coveredRepoIds.size < repoIds.size
}

/** The repo-derived rows overlaid with the hydrated ones, so a repo without a setup still groups. */
function mergeDerivedProjectHostSetupProjection(
  derived: ProjectHostSetupProjection,
  normalized: ProjectHostSetupProjection
): ProjectHostSetupProjection {
  return {
    projects: mergeProjectionRowsById(derived.projects, normalized.projects),
    setups: mergeProjectionRowsById(derived.setups, normalized.setups)
  }
}

/** Normalize hydrated IDs onto repos and fill missing setups with repo-derived rows; the renderer selector memoizes this projection. */
export function resolveProjectHostSetupProjection(
  repos: readonly Repo[],
  floors: readonly Floor[],
  setups: readonly FloorHostSetup[],
  derived: ProjectHostSetupProjection = projectHostSetupProjectionFromRepos(repos)
): ProjectHostSetupProjection {
  const normalized = normalizeHydratedProjectHostSetupProjection(repos, floors, setups, derived)
  // Older runtimes/profiles may provide partial/empty project rows beside repos; keep repo-backed fallbacks visible.
  return hasReposWithoutFloorHostSetup(repos, setups) || normalized.changed
    ? mergeDerivedProjectHostSetupProjection(derived, normalized)
    : { projects: floors, setups }
}
