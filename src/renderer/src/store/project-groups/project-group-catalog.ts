import type { FloorGroup } from '../../../../shared/project/groups/project-group-types'
import { callRuntimeRpc } from '../../runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { catalogOwnsHost } from './project-group-owner-routing'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { getRuntimeTargetHostId } from '../../runtime/rpc/targets/runtime-client-target'
import { adoptFromEndpoint } from '../host-catalog/endpoint-catalog-adoption'
import {
  mergeByIdentity,
  unchangedMergeSource
} from '../../lib/catalog-reconciliation/catalog-identity'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'

export type FetchedFloorGroupCatalog = {
  projectGroups: FloorGroup[]
  hostId: ExecutionHostId
}

function getFloorGroupHostIdentity(group: FloorGroup): string {
  return JSON.stringify([getRepoExecutionHostId(group), group.id])
}

function mergeFetchedFloorGroupsForHost(
  previous: readonly FloorGroup[],
  fetched: FloorGroup[],
  hostId: string
): readonly FloorGroup[] {
  const fetchedIdentities = new Set(fetched.map(getFloorGroupHostIdentity))
  const preserved = previous.filter((group) => {
    const existingHostId = getRepoExecutionHostId(group)
    return (
      !catalogOwnsHost(hostId, existingHostId) ||
      fetchedIdentities.has(getFloorGroupHostIdentity(group))
    )
  })
  return unchangedMergeSource(
    previous,
    preserved,
    mergeByIdentity(preserved, fetched, getFloorGroupHostIdentity)
  )
}

export async function fetchFloorGroupCatalogForTarget(
  target: RuntimeClientTarget
): Promise<FetchedFloorGroupCatalog> {
  const fetchedGroups =
    target.kind === 'local'
      ? await window.api.projectGroups.list()
      : (
          await callRuntimeRpc<{ groups: FloorGroup[] }>(target, 'projectGroup.list', undefined, {
            timeoutMs: 15_000,
            reuseRecentCompatibilityFailure: true
          })
        ).groups
  return {
    projectGroups: fetchedGroups.map((group) =>
      adoptFromEndpoint(target, { kind: 'projectGroup', row: group })
    ),
    hostId: getRuntimeTargetHostId(target)
  }
}

export function mergeFetchedFloorGroupCatalog(
  catalog: FetchedFloorGroupCatalog,
  currentFloorGroups: readonly FloorGroup[]
): { projectGroups: readonly FloorGroup[]; hostId: ExecutionHostId } {
  return {
    projectGroups: mergeFetchedFloorGroupsForHost(
      currentFloorGroups,
      catalog.projectGroups,
      catalog.hostId
    ),
    hostId: catalog.hostId
  }
}
