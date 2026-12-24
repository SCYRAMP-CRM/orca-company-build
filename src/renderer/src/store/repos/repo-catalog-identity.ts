import type { Repo } from '../../../../shared/repository/repo-types'
import { applyInheritedFloorGroups } from '../../../../shared/project/groups/project-group-inheritance'
import { reconcileCatalogRows } from '../../../../shared/collections/catalog-row-reconcile'
import { getRepoRowIdentity } from './repo-host-identity'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { RepoSlice } from './repo-state'
import { mergeFetchedFloorCompatibilityForHost } from '../../../../shared/project/catalog/project-compatibility-host-merge'
import { floorCompatibilityFromRepos } from '../../../../shared/project/catalog/project-compatibility-merge'
import { mergeByIdentity } from '../../lib/catalog-reconciliation/catalog-identity'
import { isSavedHostCatalogRow } from './saved-host-catalog-rows'

export function mergeFetchedReposForHost(
  previous: readonly Repo[],
  fetched: readonly Repo[],
  hostId: string,
  /** The rows when the request went out; omitted, every row of the host is the answer's to drop. */
  reposAtRequest?: readonly Repo[]
): readonly Repo[] {
  const fetchedWithFloorGroups = applyInheritedFloorGroups(previous, fetched)
  const fetchedIdentities = new Set(fetchedWithFloorGroups.map(getRepoRowIdentity))
  const requested = reposAtRequest ? new Set(reposAtRequest.map(getRepoRowIdentity)) : null
  const preserved = previous.filter((repo) => {
    const identity = getRepoRowIdentity(repo)
    return (
      getRepoExecutionHostId(repo) !== hostId ||
      fetchedIdentities.has(identity) ||
      // Added after the request: an answer that predates it cannot drop it.
      (requested !== null && !requested.has(identity) && !isSavedHostCatalogRow(repo))
    )
  })
  return reconcileCatalogRows(
    previous,
    mergeByIdentity(preserved, fetchedWithFloorGroups, getRepoRowIdentity),
    getRepoRowIdentity
  )
}

export function mergeFloorCompatibilityForHostRepoChange({
  previous,
  nextRepos,
  hostId
}: {
  previous: Pick<RepoSlice, 'projects' | 'projectHostSetups'>
  nextRepos: readonly Repo[]
  hostId: string
}): Pick<RepoSlice, 'projects' | 'projectHostSetups'> {
  return mergeFetchedFloorCompatibilityForHost({
    previous,
    fetched: floorCompatibilityFromRepos(nextRepos),
    repos: nextRepos,
    hostId
  })
}
