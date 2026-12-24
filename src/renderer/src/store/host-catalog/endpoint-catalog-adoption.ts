// Stamp endpoint ownership once: paired server rows use runtime:E, local-app rows retain their named hosts; per-kind arms select owner fields.
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import type { FloorGroup } from '../../../../shared/project/groups/project-group-types'
import type { FloorHostSetup } from '../../../../shared/project/project-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import {
  LOCAL_EXECUTION_HOST_ID,
  toSshExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import {
  adoptEndpointFloorHostSetup,
  adoptEndpointRepo
} from '../../../../shared/project/catalog/endpoint-catalog-adoption'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { WorktreeSortOrderUpdate } from '../../../../shared/worktree/metadata/sort-order-update'
import { getRuntimeTargetHostId } from '../../runtime/rpc/targets/runtime-client-target'

export type FetchedRepo = { kind: 'repo'; row: Repo }
export type FetchedFloorGroup = { kind: 'projectGroup'; row: FloorGroup }
export type FetchedFloorHostSetup = { kind: 'projectHostSetup'; row: FloorHostSetup }
export type FetchedFolderWorkspace = {
  kind: 'folderWorkspace'
  row: FolderWorkspace
  /** The row's own host on this app (explicit host, SSH connection, then its project group). */
  resolveOwnHostId: (workspace: FolderWorkspace) => ExecutionHostId
}
type WorktreeEventRow = {
  repoId: string
  renamed?: { oldWorktreeId: string; newWorktreeId: string }
  sortOrderOnly?: boolean
  sortOrders?: WorktreeSortOrderUpdate[]
}
/** A worktree change or activation an endpoint pushed; the endpoint is its only owner fact. */
export type EndpointWorktreeEvent = { kind: 'worktreeEvent'; row: WorktreeEventRow }
export type OwnedWorktreeEvent = WorktreeEventRow &
  (
    | { executionHostId: ExecutionHostId; forceLocalOwner?: never }
    | { executionHostId?: never; forceLocalOwner: true }
  )
/** A worktree an endpoint just created, stamped before any listing has seen it. */
export type CreatedWorktree = {
  kind: 'createdWorktree'
  /** The host the caller asked for; it wins, since the endpoint was derived from it. */
  requestedHostId: ExecutionHostId | undefined
  /** The repo's own host in this app's catalog. */
  resolveOwnHostId: () => ExecutionHostId
}
export type FetchedRow =
  | FetchedRepo
  | FetchedFloorGroup
  | FetchedFloorHostSetup
  | FetchedFolderWorkspace
  | EndpointWorktreeEvent
  | CreatedWorktree

export function adoptFromEndpoint(target: RuntimeClientTarget, fetched: FetchedRepo): Repo
export function adoptFromEndpoint(
  target: RuntimeClientTarget,
  fetched: FetchedFloorGroup
): FloorGroup
export function adoptFromEndpoint(
  target: RuntimeClientTarget,
  fetched: FetchedFloorHostSetup
): FloorHostSetup
export function adoptFromEndpoint(
  target: RuntimeClientTarget,
  fetched: FetchedFolderWorkspace
): FolderWorkspace
export function adoptFromEndpoint(
  target: RuntimeClientTarget,
  fetched: EndpointWorktreeEvent
): OwnedWorktreeEvent
export function adoptFromEndpoint(
  target: RuntimeClientTarget,
  fetched: CreatedWorktree
): ExecutionHostId
export function adoptFromEndpoint(
  target: RuntimeClientTarget,
  fetched: FetchedRow
): Repo | FloorGroup | FloorHostSetup | FolderWorkspace | OwnedWorktreeEvent | ExecutionHostId {
  switch (fetched.kind) {
    case 'repo':
      return adoptEndpointRepo(target, fetched.row)
    case 'projectGroup':
      return adoptFloorGroup(target, fetched.row)
    case 'projectHostSetup':
      return adoptEndpointFloorHostSetup(target, fetched.row)
    case 'folderWorkspace':
      return {
        ...fetched.row,
        executionHostId:
          target.kind === 'environment'
            ? getRuntimeTargetHostId(target)
            : fetched.resolveOwnHostId(fetched.row)
      }
    case 'worktreeEvent':
      // Local-app events span local/direct-SSH repos; pin refresh to this app, not a single host.
      return target.kind === 'environment'
        ? { ...fetched.row, executionHostId: getRuntimeTargetHostId(target) }
        : { ...fetched.row, forceLocalOwner: true }
    case 'createdWorktree':
      return (
        fetched.requestedHostId ??
        (target.kind === 'environment'
          ? getRuntimeTargetHostId(target)
          : fetched.resolveOwnHostId())
      )
  }
}

function adoptFloorGroup(target: RuntimeClientTarget, floorGroup: FloorGroup): FloorGroup {
  if (target.kind === 'environment') {
    return { ...floorGroup, executionHostId: getRuntimeTargetHostId(target) }
  }
  if (floorGroup.connectionId) {
    return { ...floorGroup, executionHostId: toSshExecutionHostId(floorGroup.connectionId) }
  }
  return { ...floorGroup, executionHostId: LOCAL_EXECUTION_HOST_ID }
}
