import type { Floor, FloorHostSetup } from '../project-types'
import type { Repo } from '../../repository/repo-types'
import { reconcileCatalogRows } from '../../collections/catalog-row-reconcile'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId
} from '../../execution-host/execution-host'
import {
  type FloorCatalogRows,
  getFloorHostSetupOwnerKey,
  getReposById,
  getSourceRepoIdsOutsideHost,
  mergePreviousFloorMetadata,
  mergeFloorCompatibilityFloors,
  mergeFloorHostSetupCompatibility,
  mergeFloorHostSetupsByOwner,
  floorCompatibilityFromRepos,
  floorWithCurrentSourceRepoIds,
  floorWithLocalHostRepoDisplayName
} from './project-compatibility-merge'
import type { ProjectHostSetupProjection } from '../host-setup/project-host-setup-projection'

export function getFloorHostIds(
  floor: Floor,
  setups: readonly FloorHostSetup[],
  repos: readonly Repo[]
): Set<string> {
  const hostIds = getExplicitFloorHostIds(floor, setups, repos)
  if (hostIds.size === 0) {
    hostIds.add(LOCAL_EXECUTION_HOST_ID)
  }
  return hostIds
}

export function getExplicitFloorHostIds(
  floor: Floor,
  setups: readonly FloorHostSetup[],
  repos: readonly Repo[]
): Set<string> {
  const hostIds = new Set<string>()
  const sourceRepoIds = new Set(floor.sourceRepoIds)
  for (const setup of setups) {
    if (setup.projectId === floor.id) {
      hostIds.add(setup.hostId)
    }
  }
  for (const repo of repos) {
    if (sourceRepoIds.has(repo.id)) {
      hostIds.add(getRepoExecutionHostId(repo))
    }
  }
  return hostIds
}

export function indexFloorHostSetupsByFloorId(
  setups: readonly FloorHostSetup[]
): Map<string, FloorHostSetup[]> {
  const setupsByFloorId = new Map<string, FloorHostSetup[]>()
  for (const setup of setups) {
    const existing = setupsByFloorId.get(setup.projectId)
    if (existing) {
      existing.push(setup)
    } else {
      setupsByFloorId.set(setup.projectId, [setup])
    }
  }
  return setupsByFloorId
}

export function getFloorSourceRepos(
  floor: Floor,
  reposById: ReadonlyMap<string, readonly Repo[]>
): Repo[] {
  const sourceRepos: Repo[] = []
  for (const repoId of floor.sourceRepoIds) {
    for (const repo of reposById.get(repoId) ?? []) {
      sourceRepos.push(repo)
    }
  }
  return sourceRepos
}

// Why: the host-id resolvers rescan every setup and repo per project; feeding them the project's own slices keeps a catalog refresh linear.
export function createFloorHostIdIndex(
  setups: readonly FloorHostSetup[],
  reposById: ReadonlyMap<string, readonly Repo[]>,
  resolveHostIds: (
    floor: Floor,
    setups: readonly FloorHostSetup[],
    repos: readonly Repo[]
  ) => Set<string>
): (floor: Floor) => ReadonlySet<string> {
  const noSetups: readonly FloorHostSetup[] = []
  const hostIdsByFloor = new Map<Floor, ReadonlySet<string>>()
  let setupsByFloorId: Map<string, FloorHostSetup[]> | null = null
  return (floor) => {
    const cached = hostIdsByFloor.get(floor)
    if (cached) {
      return cached
    }
    setupsByFloorId ??= indexFloorHostSetupsByFloorId(setups)
    const hostIds = resolveHostIds(
      floor,
      setupsByFloorId.get(floor.id) ?? noSetups,
      getFloorSourceRepos(floor, reposById)
    )
    hostIdsByFloor.set(floor, hostIds)
    return hostIds
  }
}

// Why: mergePreviousProjectMetadata scans the whole catalog's repo key set; a view holding only this pair's repos keeps that scan per-project.
export function restrictReposToFloorPair(
  previous: Floor,
  current: Floor,
  reposById: ReadonlyMap<string, readonly Repo[]>
): Map<string, readonly Repo[]> {
  const restricted = new Map<string, readonly Repo[]>()
  for (const floor of [previous, current]) {
    for (const repoId of floor.sourceRepoIds) {
      const matches = reposById.get(repoId)
      if (matches) {
        restricted.set(repoId, matches)
      }
    }
  }
  return restricted
}

export function mergeFetchedFloorCompatibilityForHost({
  previous,
  fetched,
  repos,
  hostId
}: {
  previous: FloorCatalogRows
  fetched: FloorCatalogRows
  repos: readonly Repo[]
  hostId: string
}): FloorCatalogRows {
  const setupBelongsToFetchedCatalog = (setup: FloorHostSetup): boolean => {
    if (hostId !== LOCAL_EXECUTION_HOST_ID) {
      return setup.hostId === hostId
    }
    const owner = parseExecutionHostId(setup.hostId)
    // Why: desktop persistence owns local and direct-SSH setups; runtime setups stay authoritative on their remote Orca server.
    return setup.hostId === LOCAL_EXECUTION_HOST_ID || owner?.kind === 'ssh'
  }
  const fetchedSetupsForHost = fetched.projectHostSetups.filter(setupBelongsToFetchedCatalog)
  const preservedSetups = previous.projectHostSetups.filter(
    (setup) => !setupBelongsToFetchedCatalog(setup)
  )
  const floorHostSetups = mergeFloorHostSetupsByOwner(preservedSetups, fetchedSetupsForHost)
  const previousFloorById = new Map(previous.projects.map((floor) => [floor.id, floor]))
  const reposById = getReposById(repos)
  const currentRepoIds = new Set(repos.map((repo) => repo.id))
  const fetchedFloorHostIds = createFloorHostIdIndex(
    fetched.projectHostSetups,
    reposById,
    getFloorHostIds
  )
  const previousFloorHostIds = createFloorHostIdIndex(
    previous.projectHostSetups,
    reposById,
    getFloorHostIds
  )
  const currentFloorOwnerHostIds = createFloorHostIdIndex(
    floorHostSetups,
    reposById,
    getExplicitFloorHostIds
  )
  const floorHasCurrentOwnerOutsideHost = (floor: Floor): boolean => {
    for (const ownerHostId of currentFloorOwnerHostIds(floor)) {
      if (ownerHostId !== hostId) {
        return true
      }
    }
    return false
  }
  const fetchedFloors = fetched.projects
    .filter((floor) => {
      const previousFloor = previousFloorById.get(floor.id)
      // Why: repo-derived compatibility projects include every host; a one-host refresh should only reconcile or prune that host's ownership.
      return (
        fetchedFloorHostIds(floor).has(hostId) ||
        (previousFloor ? previousFloorHostIds(previousFloor).has(hostId) : false)
      )
    })
    .map((floor) => {
      const previousFloor = previousFloorById.get(floor.id)
      return previousFloor
        ? mergePreviousFloorMetadata(
            previousFloor,
            floor,
            restrictReposToFloorPair(previousFloor, floor, reposById),
            hostId
          )
        : floorWithLocalHostRepoDisplayName(
            floorWithCurrentSourceRepoIds(floor, currentRepoIds),
            reposById
          )
    })
  const fetchedFloorIds = new Set(fetchedFloors.map((floor) => floor.id))
  const preservedFloors = previous.projects.filter(
    (floor) =>
      !fetchedFloorIds.has(floor.id) &&
      (!previousFloorHostIds(floor).has(hostId) || floorHasCurrentOwnerOutsideHost(floor))
  )
  // Both merges allocate even when unchanged; reconcile by producer dedupe keys to recover previous row identity.
  return {
    projects: reconcileCatalogRows(
      previous.projects,
      mergeFloorCompatibilityFloors(
        preservedFloors.map((floor) => {
          const sourceRepoIds = getSourceRepoIdsOutsideHost(floor, reposById, hostId)
          return sourceRepoIds.length === floor.sourceRepoIds.length
            ? floor
            : { ...floor, sourceRepoIds }
        }),
        fetchedFloors
      ),
      (floor) => floor.id
    ),
    projectHostSetups: reconcileCatalogRows(
      previous.projectHostSetups,
      floorHostSetups,
      getFloorHostSetupOwnerKey
    )
  }
}

/** One host's fetched catalog folded into the all-host project rows, as each host refresh does. */
export function mergeFetchedHostFloorCatalog({
  previous,
  fetched,
  repos,
  hostId
}: {
  previous: FloorCatalogRows
  fetched: ProjectHostSetupProjection
  repos: readonly Repo[]
  hostId: string
}): FloorCatalogRows {
  return mergeFetchedFloorCompatibilityForHost({
    previous,
    fetched: mergeFloorHostSetupCompatibility(floorCompatibilityFromRepos(repos), fetched),
    repos,
    hostId
  })
}
