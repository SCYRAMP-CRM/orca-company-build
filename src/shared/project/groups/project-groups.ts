import { getDefaultRepoHookSettings } from '../../workspace-setup/repo-hook-settings-defaults'
import { WorkspaceHookSettingsSchema } from '../../workspace-setup/hooks/workspace-hook-settings-schema'
import { isPlainObject } from '../../floor/floor-legacy-keys'
import { normalizeExecutionHostId } from '../../execution-host/execution-host'
import type { FloorGroup, FloorGroupCreatedFrom } from './project-group-types'
import type { Repo } from '../../repository/repo-types'
import { createNonSecureContextUuid } from '../../identifiers/non-secure-context-uuid'

export const UNGROUPED_PROJECT_GROUP_KEY = 'project-group:ungrouped'

export function normalizeFloorGroupName(name: string, fallback = 'Untitled group'): string {
  const trimmed = name.trim()
  return trimmed.length > 0 ? trimmed : fallback
}

export function createFloorGroup(input: {
  name: string
  parentPath?: string | null
  connectionId?: string | null
  parentGroupId?: string | null
  createdFrom: FloorGroupCreatedFrom
  tabOrder: number
  now?: number
}): FloorGroup {
  const now = input.now ?? Date.now()
  return {
    id: createNonSecureContextUuid(),
    name: normalizeFloorGroupName(input.name),
    parentPath: input.parentPath ?? null,
    connectionId: input.connectionId ?? null,
    parentGroupId: input.parentGroupId ?? null,
    createdFrom: input.createdFrom,
    tabOrder: input.tabOrder,
    isCollapsed: false,
    color: null,
    createdAt: now,
    updatedAt: now
  }
}

function floorGroupHooks(value: unknown): FloorGroup['hookSettings'] {
  if (!isPlainObject(value)) {
    return undefined
  }
  const defaults = getDefaultRepoHookSettings()
  const settings = {
    ...defaults,
    ...value,
    scripts: { ...defaults.scripts, ...(isPlainObject(value.scripts) ? value.scripts : {}) }
  }
  // Keep fields written by a newer host when the settings this version understands are valid.
  return WorkspaceHookSettingsSchema.safeParse(settings).success ? settings : undefined
}

export function normalizeFloorGroups(value: unknown): FloorGroup[] {
  if (!Array.isArray(value)) {
    return []
  }
  const groups: FloorGroup[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (!isPlainObject(raw)) {
      continue
    }
    if (typeof raw.id !== 'string' || seen.has(raw.id)) {
      continue
    }
    seen.add(raw.id)
    const now = Date.now()
    const executionHostId = normalizeExecutionHostId(
      typeof raw.executionHostId === 'string' ? raw.executionHostId : null
    )
    const hookSettings = floorGroupHooks(raw.hookSettings)
    groups.push({
      id: raw.id,
      name: normalizeFloorGroupName(typeof raw.name === 'string' ? raw.name : ''),
      ...(hookSettings ? { hookSettings } : {}),
      parentPath: typeof raw.parentPath === 'string' ? raw.parentPath : null,
      connectionId: typeof raw.connectionId === 'string' ? raw.connectionId : null,
      parentGroupId: typeof raw.parentGroupId === 'string' ? raw.parentGroupId : null,
      createdFrom:
        raw.createdFrom === 'manual' ||
        raw.createdFrom === 'folder-scan' ||
        raw.createdFrom === 'migration'
          ? raw.createdFrom
          : 'manual',
      tabOrder:
        typeof raw.tabOrder === 'number' && Number.isFinite(raw.tabOrder) ? raw.tabOrder : 0,
      ...(typeof raw.rootProjectOrder === 'number' && Number.isFinite(raw.rootProjectOrder)
        ? { rootProjectOrder: raw.rootProjectOrder }
        : {}),
      isCollapsed: raw.isCollapsed === true,
      color: typeof raw.color === 'string' ? raw.color : null,
      createdAt:
        typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now,
      updatedAt:
        typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
      // Why: runtime-owned groups otherwise look local after persistence reload.
      ...(executionHostId ? { executionHostId } : {})
    })
  }
  groups.sort(
    (left, right) => left.tabOrder - right.tabOrder || left.name.localeCompare(right.name)
  )
  for (const group of groups) {
    if (group.parentGroupId === group.id || !seen.has(group.parentGroupId ?? '')) {
      group.parentGroupId = null
    }
  }
  return groups
}

export function clearMissingFloorGroupMemberships(repos: Repo[], groups: FloorGroup[]): Repo[] {
  const groupIds = new Set(groups.map((group) => group.id))
  return repos.map((repo) =>
    repo.projectGroupId && !groupIds.has(repo.projectGroupId)
      ? { ...repo, projectGroupId: null }
      : repo
  )
}

export type FloorGroupChildIndex = ReadonlyMap<string, string[]>

/** Build once and reuse when collecting subtrees for more than one root. */
export function buildFloorGroupChildIndex(
  groups: readonly Pick<FloorGroup, 'id' | 'parentGroupId'>[]
): FloorGroupChildIndex {
  const childGroupsByParentId = new Map<string, string[]>()
  for (const group of groups) {
    if (!group.parentGroupId) {
      continue
    }
    const children = childGroupsByParentId.get(group.parentGroupId) ?? []
    children.push(group.id)
    childGroupsByParentId.set(group.parentGroupId, children)
  }
  return childGroupsByParentId
}

export function getFloorGroupSubtreeIds(
  groups: readonly Pick<FloorGroup, 'id' | 'parentGroupId'>[],
  rootGroupId: string
): Set<string> {
  return collectFloorGroupSubtreeIds(buildFloorGroupChildIndex(groups), rootGroupId)
}

export function collectFloorGroupSubtreeIds(
  childGroupsByParentId: FloorGroupChildIndex,
  rootGroupId: string
): Set<string> {
  const subtreeIds = new Set<string>()
  const pending = [rootGroupId]
  while (pending.length > 0) {
    const groupId = pending.pop()!
    if (subtreeIds.has(groupId)) {
      continue
    }
    subtreeIds.add(groupId)
    // Wide imported trees can exceed V8’s spread argument limit; append children individually.
    for (const childGroupId of childGroupsByParentId.get(groupId) ?? []) {
      pending.push(childGroupId)
    }
  }
  return subtreeIds
}

/** Use explicit group rank, else global repo rank, so drag midpoint math and sidebar order agree. */
export function getEffectiveFloorGroupManualRank(
  repo: Pick<Repo, 'id' | 'projectGroupOrder'> | undefined,
  repoOrderRankById?: ReadonlyMap<string, number>,
  siblingFallbackIndex?: number
): number {
  if (!repo) {
    return Number.POSITIVE_INFINITY
  }
  const order = repo.projectGroupOrder
  if (typeof order === 'number' && Number.isFinite(order)) {
    return order
  }
  const repoRank = repoOrderRankById?.get(repo.id)
  if (repoRank !== undefined) {
    return repoRank * 1000
  }
  if (siblingFallbackIndex !== undefined) {
    return siblingFallbackIndex * 1000
  }
  return Number.POSITIVE_INFINITY
}

export function getNextFloorGroupOrder(repos: readonly Repo[], groupId: string | null): number {
  let max = -1
  for (const repo of repos) {
    if ((repo.projectGroupId ?? null) !== groupId) {
      continue
    }
    const order = repo.projectGroupOrder
    if (typeof order === 'number' && Number.isFinite(order)) {
      max = Math.max(max, order)
    }
  }
  return max + 1
}

/** Deduplicate group IDs in first-seen order with last-copy values, matching id-keyed lookup behavior across host copies (#30045). */
export function getDistinctFloorGroups<T extends Pick<FloorGroup, 'id'>>(
  floorGroups: readonly T[]
): T[] {
  return [...new Map(floorGroups.map((group) => [group.id, group])).values()]
}

/** Compatibility for existing mobile and extension clients. */
export { buildFloorGroupChildIndex as buildProjectGroupChildIndex }
