import type { Floor, FloorHostSetup, FloorUpdateArgs } from '../project-types'
import type { Repo } from '../../repository/repo-types'
import {
  mergeCatalogCreatedAt,
  mergeCatalogUpdatedAt,
  projectHostSetupProjectionFromRepos
} from '../host-setup/project-host-setup-projection'
import { applyPortableFloorFieldMerge } from './project-portable-field-merge'
import type { ProjectHostSetupProjection } from '../host-setup/project-host-setup-projection'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../execution-host/execution-host'

/** A catalog's project rows and the host setups that place them. */
export type FloorCatalogRows = {
  projects: readonly Floor[]
  projectHostSetups: readonly FloorHostSetup[]
}

export function floorCompatibilityFromRepos(repos: readonly Repo[]): FloorCatalogRows {
  const projection = projectHostSetupProjectionFromRepos(repos)
  return {
    projects: projection.projects,
    projectHostSetups: projection.setups
  }
}

export function mergeFloorCompatibilityFloor(base: Floor, overlay: Floor): Floor {
  const localWindowsRuntimePreference =
    'localWindowsRuntimePreference' in overlay
      ? overlay.localWindowsRuntimePreference
      : base.localWindowsRuntimePreference
  const floor: Floor = {
    ...base,
    ...overlay,
    // Why: all-host startup fetches hosts separately; one host's record must not erase repo ownership learned from another host with the same id.
    sourceRepoIds: [...new Set([...base.sourceRepoIds, ...overlay.sourceRepoIds])],
    // Zero means unknown, not epoch; plain min/max would let missing timestamps beat real evidence.
    createdAt: mergeCatalogCreatedAt(base.createdAt, overlay.createdAt),
    updatedAt: mergeCatalogUpdatedAt(base.updatedAt, overlay.updatedAt)
  }
  if (localWindowsRuntimePreference === undefined) {
    delete floor.localWindowsRuntimePreference
  } else {
    floor.localWindowsRuntimePreference = localWindowsRuntimePreference
  }
  applyPortableFloorFieldMerge(floor, base, overlay)
  return floor
}

export function mergeFloorCompatibilityFloors(
  base: readonly Floor[],
  overlay: readonly Floor[]
): Floor[] {
  const merged = [...base]
  const indexById = new Map(merged.map((entry, index) => [entry.id, index]))
  for (const entry of overlay) {
    const index = indexById.get(entry.id)
    if (index === undefined) {
      indexById.set(entry.id, merged.length)
      merged.push(entry)
    } else {
      merged[index] = mergeFloorCompatibilityFloor(merged[index]!, entry)
    }
  }
  return merged
}

export function mergeUpdatedFloorCompatibilityFloor(
  base: Floor,
  updated: Floor,
  updates: FloorUpdateArgs['updates'],
  reposById: ReadonlyMap<string, readonly Repo[]>
): Floor {
  const floor = mergeFloorCompatibilityFloor(base, updated)
  floor.displayName = getLocalHostRepoDisplayName(floor, reposById) ?? base.displayName
  if ('localWindowsRuntimePreference' in updates) {
    const localWindowsRuntimePreference =
      'localWindowsRuntimePreference' in updated
        ? updated.localWindowsRuntimePreference
        : updates.localWindowsRuntimePreference
    // Why: project.update returns one host's record, but preference clears must override the cross-host metadata-preservation merge.
    if (localWindowsRuntimePreference === undefined) {
      delete floor.localWindowsRuntimePreference
    } else {
      floor.localWindowsRuntimePreference = localWindowsRuntimePreference
    }
  }
  return floor
}

export function getCurrentSourceRepoIds(
  floor: Floor,
  currentRepoIds: ReadonlySet<string>
): string[] {
  return floor.sourceRepoIds.filter((repoId) => currentRepoIds.has(repoId))
}

export function getReposById(repos: readonly Repo[]): Map<string, Repo[]> {
  const reposById = new Map<string, Repo[]>()
  for (const repo of repos) {
    const existing = reposById.get(repo.id)
    if (existing) {
      existing.push(repo)
    } else {
      reposById.set(repo.id, [repo])
    }
  }
  return reposById
}

export function getSourceRepoIdsOutsideHost(
  floor: Floor,
  reposById: ReadonlyMap<string, readonly Repo[]>,
  hostId: string
): string[] {
  return floor.sourceRepoIds.filter((repoId) => {
    const repos = reposById.get(repoId) ?? []
    return repos.some((repo) => getRepoExecutionHostId(repo) !== hostId)
  })
}

export function getMergedSourceRepoIdsForHostRefresh(
  previous: Floor,
  current: Floor,
  reposById: ReadonlyMap<string, readonly Repo[]>,
  hostId: string
): string[] {
  // Current-first ownership order stays stable across host refreshes; prefixing other hosts prevented row identity reuse.
  return [
    ...new Set([
      ...getCurrentSourceRepoIds(current, new Set(reposById.keys())),
      ...getSourceRepoIdsOutsideHost(previous, reposById, hostId)
    ])
  ]
}

export function floorWithCurrentSourceRepoIds(
  floor: Floor,
  currentRepoIds: ReadonlySet<string>
): Floor {
  const sourceRepoIds = getCurrentSourceRepoIds(floor, currentRepoIds)
  return sourceRepoIds.length === floor.sourceRepoIds.length ? floor : { ...floor, sourceRepoIds }
}

function getHostRepo(
  floor: Floor,
  reposById: ReadonlyMap<string, readonly Repo[]>,
  hostId: string
): Repo | null {
  for (const repoId of floor.sourceRepoIds) {
    for (const repo of reposById.get(repoId) ?? []) {
      if (getRepoExecutionHostId(repo) === hostId) {
        return repo
      }
    }
  }
  return null
}

function getLocalHostRepo(
  floor: Floor,
  reposById: ReadonlyMap<string, readonly Repo[]>
): Repo | null {
  return getHostRepo(floor, reposById, LOCAL_EXECUTION_HOST_ID)
}

export function getLocalHostRepoBadgeColor(
  floor: Floor,
  reposById: ReadonlyMap<string, readonly Repo[]>
): string | null {
  return getLocalHostRepo(floor, reposById)?.badgeColor ?? null
}

// Why: the project name is per-machine repo metadata, like badge color; another host's checkout name must not replace it.
export function getLocalHostRepoDisplayName(
  floor: Floor,
  reposById: ReadonlyMap<string, readonly Repo[]>
): string | null {
  return getLocalHostRepo(floor, reposById)?.displayName ?? null
}

export function floorWithLocalHostRepoDisplayName(
  floor: Floor,
  reposById: ReadonlyMap<string, readonly Repo[]>
): Floor {
  const displayName = getLocalHostRepoDisplayName(floor, reposById)
  return displayName === null || displayName === floor.displayName
    ? floor
    : { ...floor, displayName }
}

// Why: a host's setup response carries only that host's name and repos; keep the local checkout's name and other hosts' ownership.
export function upsertFloorKeepingLocalName(
  floors: readonly Floor[],
  floor: Floor,
  repos: readonly Repo[]
): Floor[] {
  const existing = floors.find((entry) => entry.id === floor.id)
  const sourceRepoIds = [...new Set([...(existing?.sourceRepoIds ?? []), ...floor.sourceRepoIds])]
  const next = floorWithLocalHostRepoDisplayName({ ...floor, sourceRepoIds }, getReposById(repos))
  return existing
    ? floors.map((entry) => (entry.id === floor.id ? next : entry))
    : [...floors, next]
}

export function mergePreviousFloorMetadata(
  previous: Floor,
  current: Floor,
  reposById: ReadonlyMap<string, readonly Repo[]>,
  hostId: string
): Floor {
  const floor = mergeFloorCompatibilityFloor(previous, current)
  const sourceRepoIds = getMergedSourceRepoIdsForHostRefresh(previous, current, reposById, hostId)
  const mergedSources = { ...floor, sourceRepoIds }
  const localRepo = getLocalHostRepo(mergedSources, reposById)
  // Why: name and color are per-host repo metadata; the local checkout wins, else the refreshing host's repo carries its renames.
  floor.displayName =
    (localRepo ?? getHostRepo(mergedSources, reposById, hostId))?.displayName ??
    previous.displayName
  if (localRepo) {
    floor.badgeColor = localRepo.badgeColor
  }
  if (hostId === LOCAL_EXECUTION_HOST_ID) {
    // Why: localWindowsRuntimePreference belongs to the local host; a local refresh that omits it is authoritative and clears stale renderer state.
    if ('localWindowsRuntimePreference' in current) {
      if (current.localWindowsRuntimePreference === undefined) {
        delete floor.localWindowsRuntimePreference
      } else {
        floor.localWindowsRuntimePreference = current.localWindowsRuntimePreference
      }
    } else {
      delete floor.localWindowsRuntimePreference
    }
  } else if (previous.localWindowsRuntimePreference !== undefined) {
    // Why: a remote runtime's local Windows preference must not overwrite the client-local project runtime setting.
    floor.localWindowsRuntimePreference = previous.localWindowsRuntimePreference
  }
  return {
    ...floor,
    // Why: fetched project metadata can lag repo.list; track ownership to the reconciled repos so removed-host repos don't linger.
    sourceRepoIds
  }
}

export function mergeFloorHostSetupCompatibility(
  derived: FloorCatalogRows,
  fetched: ProjectHostSetupProjection
): FloorCatalogRows {
  const fetchedRepoSetupKeys = new Set(fetched.setups.map(getRepoDerivedSetupKey))
  const derivedSetups = derived.projectHostSetups.filter(
    (setup) => !fetchedRepoSetupKeys.has(getRepoDerivedSetupKey(setup))
  )
  const floorHostSetups = mergeFloorHostSetupsByOwner(derivedSetups, fetched.setups)
  const setupFloorIds = new Set(floorHostSetups.map((setup) => setup.projectId))
  const fetchedFloorIds = new Set(fetched.projects.map((floor) => floor.id))
  return {
    projects: mergeFloorCompatibilityFloors(derived.projects, fetched.projects).filter(
      (floor) => fetchedFloorIds.has(floor.id) || setupFloorIds.has(floor.id)
    ),
    projectHostSetups: floorHostSetups
  }
}

export function getRepoDerivedSetupKey(setup: FloorHostSetup): string {
  // Why: authoritative routing provenance may be absent from the repo-derived fallback it replaces.
  return JSON.stringify([setup.hostId, setup.repoId || setup.id])
}

export function getFloorHostSetupOwnerKey(setup: FloorHostSetup): string {
  return JSON.stringify([
    setup.hostId,
    setup.executionHostId ?? setup.hostId,
    setup.runtimeOwnerEnvironmentId ?? null,
    setup.memberId ?? null,
    setup.repoId || setup.id
  ])
}

export function mergeFloorHostSetupsByOwner(
  base: readonly FloorHostSetup[],
  overlay: readonly FloorHostSetup[]
): FloorHostSetup[] {
  const merged = [...base]
  const indexByOwner = new Map(
    merged.map((entry, index) => [getFloorHostSetupOwnerKey(entry), index])
  )
  for (const entry of overlay) {
    const index = indexByOwner.get(getFloorHostSetupOwnerKey(entry))
    if (index === undefined) {
      indexByOwner.set(getFloorHostSetupOwnerKey(entry), merged.length)
      merged.push(entry)
    } else {
      merged[index] = entry
    }
  }
  return merged
}
