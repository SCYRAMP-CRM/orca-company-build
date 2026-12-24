import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type { FloorGroup } from '../../../../shared/project/groups/project-group-types'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { findIndexedFloorGroupOwner } from '@/lib/workspace/ownership/worktree-runtime-owner-index'
import {
  getRuntimeTargetHostId,
  ipcOrRuntimeTargetForHostId
} from '@/runtime/rpc/targets/runtime-client-target'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'

type FloorGroupOwnerRecord = Pick<FloorGroup, 'id' | 'connectionId' | 'executionHostId'>
type RoutingSettings = Pick<GlobalSettings, 'activeRuntimeEnvironmentId'> | null | undefined

type FloorGroupOwnerRoutingState = {
  projectGroups: readonly FloorGroupOwnerRecord[]
  settings: RoutingSettings
}

// Normalize legacy padded/invalid host stamps so routing and catalog identity agree.

export function catalogOwnsHost(catalogHostId: string, rowHostId: string): boolean {
  if (catalogHostId !== LOCAL_EXECUTION_HOST_ID) {
    return catalogHostId === rowHostId
  }
  return parseExecutionHostId(rowHostId)?.kind !== 'runtime'
}

export function projectGroupMatchesOwnerHost(
  group: FloorGroupOwnerRecord,
  groupId: string,
  ownerHostId: ExecutionHostId | null
): boolean {
  if (group.id !== groupId) {
    return false
  }
  return ownerHostId ? catalogOwnsHost(ownerHostId, getRepoExecutionHostId(group)) : true
}

export function resolveFloorGroupOwnerHostId(
  state: FloorGroupOwnerRoutingState,
  groupId: string,
  hostId?: ExecutionHostId
): ExecutionHostId | null {
  const owner = findIndexedFloorGroupOwner(state.projectGroups, groupId, hostId)
  if (!owner) {
    return null
  }
  if (hostId) {
    return hostId
  }
  // Why: an unstamped row carries no owner, so keep the focused-host behavior instead of assuming local.
  if (!owner.executionHostId && !owner.connectionId) {
    return null
  }
  return getRepoExecutionHostId(owner)
}

/** Route group mutations to owner; null without a row. Direct SSH groups use this app’s catalog/IPC. */
export function runtimeTargetForFloorGroupOwner(
  state: Pick<FloorGroupOwnerRoutingState, 'projectGroups'>,
  groupId: string,
  hostId?: ExecutionHostId
): RuntimeClientTarget | null {
  const owner = findIndexedFloorGroupOwner(state.projectGroups, groupId, hostId)
  return owner ? ipcOrRuntimeTargetForHostId(hostId ?? getRepoExecutionHostId(owner)) : null
}

/** Refuse known groups absent from the target catalog; host would silently clear unknown membership. */
export function isFloorGroupJoinableFromCatalog(
  floorGroups: readonly FloorGroupOwnerRecord[],
  groupId: string,
  catalog: RuntimeClientTarget
): boolean {
  const catalogHostId = getRuntimeTargetHostId(catalog)
  const copies = floorGroups.filter((group) => group.id === groupId)
  return (
    copies.length === 0 ||
    copies.some((group) => {
      const groupCatalog = ipcOrRuntimeTargetForHostId(getRepoExecutionHostId(group))
      return groupCatalog !== null && getRuntimeTargetHostId(groupCatalog) === catalogHostId
    })
  )
}
