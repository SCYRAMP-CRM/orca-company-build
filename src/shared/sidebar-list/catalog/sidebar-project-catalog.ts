import {
  LOCAL_EXECUTION_HOST_ID,
  toSshExecutionHostId,
  type ExecutionHostId
} from '../../execution-host/execution-host'
import {
  adoptEndpointFloorCatalog,
  adoptEndpointRepo
} from '../../project/catalog/endpoint-catalog-adoption'
import { applyManualRepoOrder } from '../../repository/manual-repo-order'
import { applyInheritedFloorGroups } from '../../project/groups/project-group-inheritance'
import {
  buildMobileFloorSectionCatalog,
  type MobileFloorSectionCatalog
} from './mobile-project-sections-contract'
import type { FloorCatalogRows } from '../../project/catalog/project-compatibility-merge'
import { mergeFetchedHostFloorCatalog } from '../../project/catalog/project-compatibility-host-merge'
import type { FloorGroup } from '../../project/groups/project-group-types'
import type { ProjectHostSetupProjection } from '../../project/host-setup/project-host-setup-projection'
import { resolveProjectHostSetupProjection } from '../../project/host-setup/project-host-setup-hydration'
import type { Floor, FloorHostSetup } from '../../project/project-types'
import type { PersistedUIState } from '../../orca-profiles/persisted-ui-state-types'
import type { Repo } from '../../repository/repo-types'

/** A paired server's own catalog, stamped as owned by that server, as the window's fetch adopts it. */
export type PairedServerCatalog = {
  hostId: ExecutionHostId
  repos: Repo[]
  projectGroups: FloorGroup[]
  projection: ProjectHostSetupProjection
}

/** This host's own catalog rows, as its store lists them to clients. */
export type OwnFloorCatalog = {
  repos: readonly Repo[]
  projectGroups: readonly FloorGroup[]
  projects: readonly Floor[]
  setups: readonly FloorHostSetup[]
}

/** Merge own then paired catalogs host by host like the window’s all-host fetch, respecting desktop manual repo order. */
export function buildSidebarFloorCatalog(
  own: OwnFloorCatalog,
  servers: readonly PairedServerCatalog[],
  ui: Pick<PersistedUIState, 'manualRepoOrder' | 'projectOrderBy'> | undefined
): MobileFloorSectionCatalog {
  const local = { kind: 'local' } as const
  // Fold each server into project groups established by earlier copies, matching mergeFetchedReposForHost.
  let merged: Repo[] = own.repos.map((repo) => adoptEndpointRepo(local, repo))
  for (const server of servers) {
    merged = [...merged, ...applyInheritedFloorGroups(merged, server.repos)]
  }
  const repos = applyManualRepoOrder(merged, ui?.manualRepoOrder)
  const hosts = [
    {
      hostId: LOCAL_EXECUTION_HOST_ID,
      projection: adoptEndpointFloorCatalog(local, own.projects, own.setups)
    },
    ...servers
  ]
  let rows: FloorCatalogRows = { projects: [], projectHostSetups: [] }
  for (const { hostId, projection } of hosts) {
    rows = mergeFetchedHostFloorCatalog({ previous: rows, fetched: projection, repos, hostId })
  }
  return buildMobileFloorSectionCatalog(
    repos,
    resolveProjectHostSetupProjection(repos, rows.projects, rows.projectHostSetups),
    ui?.projectOrderBy ?? 'manual',
    [
      ...own.projectGroups.map((group) => ({
        ...group,
        executionHostId: group.connectionId
          ? toSshExecutionHostId(group.connectionId)
          : LOCAL_EXECUTION_HOST_ID
      })),
      ...servers.flatMap((server) => server.projectGroups)
    ]
  )
}
