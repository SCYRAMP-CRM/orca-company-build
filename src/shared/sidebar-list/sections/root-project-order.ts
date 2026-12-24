import type { FloorGroup } from '../../project/groups/project-group-types'
import type { Repo } from '../../repository/repo-types'
import { getEffectiveFloorGroupManualRank } from '../../project/groups/project-groups'
import { getLogicalRepoOrderRankById } from './project-section-order'
import { compareCodePoints, compareSidebarText } from '../sorting/text-order'

export type RootFloorEntry =
  | { kind: 'group'; group: FloorGroup }
  | { kind: 'repo'; repo: Pick<Repo, 'id' | 'projectGroupOrder'> }

export function getRootFloorEntryKey(entry: RootFloorEntry): string {
  return entry.kind === 'group' ? `group:${entry.group.id}` : `repo:${entry.repo.id}`
}

export function getRootFloorEntryRank(
  entry: RootFloorEntry,
  repoOrder?: ReadonlyMap<string, number>
): number {
  return entry.kind === 'group'
    ? (entry.group.rootProjectOrder ?? Number.NEGATIVE_INFINITY)
    : getEffectiveFloorGroupManualRank(entry.repo, repoOrder)
}

export function compareRootFloorEntries(
  left: RootFloorEntry,
  right: RootFloorEntry,
  repoOrder?: ReadonlyMap<string, number>
): number {
  const leftRank = getRootFloorEntryRank(left, repoOrder)
  const rightRank = getRootFloorEntryRank(right, repoOrder)
  if (leftRank === rightRank) {
    return left.kind === 'group' && right.kind === 'group'
      ? left.group.tabOrder - right.group.tabOrder ||
          compareSidebarText(left.group.name, right.group.name) ||
          compareCodePoints(left.group.executionHostId ?? '', right.group.executionHostId ?? '') ||
          compareCodePoints(left.group.id, right.group.id)
      : 0
  }
  return leftRank < rightRank ? -1 : 1
}

export function getNextRootFloorOrder(
  repos: readonly Repo[],
  groups: readonly FloorGroup[]
): number | undefined {
  if (!groups.some((group) => group.rootProjectOrder !== undefined)) {
    return undefined
  }
  const groupIds = new Set(groups.map((group) => group.id))
  const repoOrder = getLogicalRepoOrderRankById(repos.map((repo) => repo.id))
  let maximum = -1000
  for (const group of groups) {
    if (!group.parentGroupId || !groupIds.has(group.parentGroupId)) {
      maximum = Math.max(maximum, group.rootProjectOrder ?? -1000)
    }
  }
  for (const repo of repos) {
    if (!repo.projectGroupId || !groupIds.has(repo.projectGroupId)) {
      maximum = Math.max(maximum, getEffectiveFloorGroupManualRank(repo, repoOrder))
    }
  }
  return maximum + 1000
}
