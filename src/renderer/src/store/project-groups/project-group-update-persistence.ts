import { getNextRootFloorOrder } from '../../../../shared/sidebar-list/sections/root-project-order'
import type {
  FloorGroup,
  FloorGroupMutation
} from '../../../../shared/project/groups/project-group-types'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { RepoSlice } from '../repos/repo-state'
import {
  FLOOR_GROUP_UPDATE_MANY_RUNTIME_CAPABILITY,
  FLOOR_ROOT_ORDER_RUNTIME_CAPABILITY
} from '../../../../shared/project/groups/project-group-order-capability'
import { runtimeEnvironmentSupportsCapability } from '@/runtime/rpc/compatibility/runtime-capability-proof'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'

function groupOrderMatchesUpdate(
  group: FloorGroup,
  updates: FloorGroupMutation['updates']
): boolean {
  return (
    (updates.rootProjectOrder === undefined ||
      (group.rootProjectOrder ?? null) === updates.rootProjectOrder) &&
    (updates.tabOrder === undefined || group.tabOrder === updates.tabOrder)
  )
}

export async function persistFloorGroupUpdate(
  target: RuntimeClientTarget,
  groupId: string,
  updates: Parameters<RepoSlice['updateProjectGroup']>[1]
): Promise<FloorGroup | null> {
  if (
    updates.rootProjectOrder !== undefined &&
    target.kind === 'environment' &&
    !(await runtimeEnvironmentSupportsCapability(
      target.environmentId,
      FLOOR_ROOT_ORDER_RUNTIME_CAPABILITY
    ))
  ) {
    return null
  }
  const updated =
    target.kind === 'local'
      ? await window.api.projectGroups.update({ groupId, updates })
      : (
          await callRuntimeRpc<{ group: FloorGroup | null }>(
            target,
            'projectGroup.update',
            { groupId, updates },
            { timeoutMs: 15_000 }
          )
        ).group
  if (!updated || !groupOrderMatchesUpdate(updated, updates)) {
    return null
  }
  return updated
}

export async function persistFloorGroupUpdates(
  target: RuntimeClientTarget,
  mutations: readonly FloorGroupMutation[]
): Promise<(FloorGroup | null)[]> {
  if (mutations.length === 0) {
    return []
  }
  if (
    mutations.length === 1 ||
    (target.kind === 'environment' &&
      !(await runtimeEnvironmentSupportsCapability(
        target.environmentId,
        FLOOR_GROUP_UPDATE_MANY_RUNTIME_CAPABILITY
      )))
  ) {
    return Promise.all(
      mutations.map(({ groupId, updates }) =>
        persistFloorGroupUpdate(target, groupId, updates).catch((err) => {
          console.error('Failed to update project group:', err)
          return null
        })
      )
    )
  }
  if (
    target.kind === 'environment' &&
    mutations.some(({ updates }) => updates.rootProjectOrder !== undefined) &&
    !(await runtimeEnvironmentSupportsCapability(
      target.environmentId,
      FLOOR_ROOT_ORDER_RUNTIME_CAPABILITY
    ))
  ) {
    return mutations.map(() => null)
  }
  const updated =
    target.kind === 'local'
      ? await window.api.projectGroups.updateMany({ mutations })
      : (
          await callRuntimeRpc<{ groups: FloorGroup[] | null }>(
            target,
            'projectGroup.updateMany',
            { mutations },
            { timeoutMs: 15_000 }
          )
        ).groups
  const byId = new Map(updated?.map((group) => [group.id, group]))
  return mutations.map(({ groupId, updates }) => {
    const group = byId.get(groupId)
    return group && groupOrderMatchesUpdate(group, updates) ? group : null
  })
}

export async function initializeNewRootFloorGroupOrder(
  target: RuntimeClientTarget,
  group: FloorGroup,
  state: Pick<RepoSlice, 'repos' | 'projectGroups'>
): Promise<FloorGroup> {
  const rootFloorOrder = !group.parentGroupId
    ? getNextRootFloorOrder(state.repos, state.projectGroups)
    : undefined
  if (rootFloorOrder === undefined) {
    return group
  }
  const groupIds = new Set(state.projectGroups.map((entry) => entry.id))
  let tabOrder = -1000
  for (const existing of state.projectGroups) {
    if (!existing.parentGroupId || !groupIds.has(existing.parentGroupId)) {
      tabOrder = Math.max(tabOrder, existing.tabOrder)
    }
  }
  return (
    (await persistFloorGroupUpdate(target, group.id, {
      rootProjectOrder: rootFloorOrder,
      tabOrder: tabOrder + 1000
    }).catch((err) => {
      console.error('Failed to initialize project group order:', err)
      return null
    })) ?? group
  )
}
