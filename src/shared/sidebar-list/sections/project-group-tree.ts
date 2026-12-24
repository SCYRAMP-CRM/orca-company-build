// The sidebar's project-group tree: which groups and projects show, in what order and depth.
// The desktop sidebar and the paired phone both list through this walk.
import type { FloorGroup } from '../../project/groups/project-group-types'
import type { ProjectSectionEntry, ProjectSectionRepo } from './project-section-grouping'
import type { Repo } from '../../repository/repo-types'
import type { FloorOrderBy } from '../../ui-chrome/ui-chrome-types'
import {
  getDistinctFloorGroups,
  getEffectiveFloorGroupManualRank
} from '../../project/groups/project-groups'
import {
  compareRecentRank,
  createRecentRankLookup,
  withRepoSectionDisplayLabels,
  type ActivityItem
} from './project-section-order'
import { compareRootFloorEntries } from './root-project-order'
import { compareCodePoints, compareSidebarText } from '../sorting/text-order'

type GroupedFloorEntry = ProjectSectionEntry<
  ActivityItem,
  ProjectSectionRepo & Partial<Pick<Repo, 'projectGroupId' | 'projectGroupOrder'>>
>

export type FloorGroupTreeVisitor<V extends GroupedFloorEntry> = {
  /** Lists a group header; returns whether its contents follow (false when collapsed). */
  group: (group: FloorGroup, depth: number, count: number) => boolean
  projects: (entries: [string, V][], depth: number) => void
}

export function walkFloorGroupTree<V extends GroupedFloorEntry>(
  args: {
    entries: readonly [string, V][]
    projectGroups: readonly FloorGroup[]
    /** Folder workspaces per group; they count toward its header. */
    folderCountByGroupId: ReadonlyMap<string, number>
    hideEmptyGroups?: boolean
    projectOrderBy: FloorOrderBy
    repoOrder: ReadonlyMap<string, number> | undefined
  },
  visit: FloorGroupTreeVisitor<V>
): void {
  const {
    entries,
    projectGroups,
    folderCountByGroupId,
    hideEmptyGroups,
    projectOrderBy,
    repoOrder
  } = args

  const groupByFloorGroupId = new Map<string | null, [string, V][]>()
  for (const entry of entries) {
    const floorGroupId = entry[1].repo?.projectGroupId ?? null
    const list = groupByFloorGroupId.get(floorGroupId) ?? []
    list.push(entry)
    groupByFloorGroupId.set(floorGroupId, list)
  }

  const sortRepoEntriesWithinGroup = (list: [string, V][]): [string, V][] => {
    if (projectOrderBy === 'recent') {
      if (list.length < 2) {
        return [...list]
      }
      const getRecentRank = createRecentRankLookup<[string, V]>()
      return [...list].sort((left, right) =>
        compareRecentRank(getRecentRank(left), getRecentRank(right))
      )
    }
    // Use projectGroupOrder with repoOrder fallback so drag midpoint ranks match rendered order.
    return [...list].sort((left, right) => {
      const leftRank = getEffectiveFloorGroupManualRank(left[1].repo, repoOrder)
      const rightRank = getEffectiveFloorGroupManualRank(right[1].repo, repoOrder)
      return leftRank - rightRank
    })
  }

  const floorGroupsById = new Map(projectGroups.map((group) => [group.id, group]))
  const childGroupsByParentId = new Map<string | null, FloorGroup[]>()
  // Why distinct: membership is id-keyed, so a same-id copy's header would sit empty (#30045).
  for (const group of getDistinctFloorGroups(projectGroups)) {
    const parentId =
      group.parentGroupId && floorGroupsById.has(group.parentGroupId) ? group.parentGroupId : null
    const children = childGroupsByParentId.get(parentId) ?? []
    children.push(group)
    childGroupsByParentId.set(parentId, children)
  }
  for (const groups of childGroupsByParentId.values()) {
    groups.sort(
      (left, right) =>
        left.tabOrder - right.tabOrder ||
        compareSidebarText(left.name, right.name) ||
        compareCodePoints(left.executionHostId ?? '', right.executionHostId ?? '') ||
        compareCodePoints(left.id, right.id)
    )
  }

  const subtreeCountByGroupId = new Map<string, number>()
  const getFloorGroupSubtreeCount = (groupId: string): number => {
    const cached = subtreeCountByGroupId.get(groupId)
    if (cached !== undefined) {
      return cached
    }
    // Seed before recursing so a malformed parent cycle cannot loop forever.
    subtreeCountByGroupId.set(groupId, 0)
    const directCount = groupByFloorGroupId.get(groupId)?.length ?? 0
    const folderWorkspaceCount = folderCountByGroupId.get(groupId) ?? 0
    const children = childGroupsByParentId.get(groupId) ?? []
    const total = children.reduce(
      (count, child) => count + getFloorGroupSubtreeCount(child.id),
      directCount + folderWorkspaceCount
    )
    subtreeCountByGroupId.set(groupId, total)
    return total
  }

  const walkFloorGroup = (floorGroup: FloorGroup, depth: number): void => {
    const count = getFloorGroupSubtreeCount(floorGroup.id)
    if (hideEmptyGroups && count === 0) {
      return
    }
    const repoEntries = sortRepoEntriesWithinGroup(groupByFloorGroupId.get(floorGroup.id) ?? [])
    if (visit.group(floorGroup, depth, count)) {
      visit.projects(withRepoSectionDisplayLabels(repoEntries), depth + 1)
      for (const childGroup of childGroupsByParentId.get(floorGroup.id) ?? []) {
        walkFloorGroup(childGroup, depth + 1)
      }
    }
    groupByFloorGroupId.delete(floorGroup.id)
  }

  const remainingRepoEntries = [...(groupByFloorGroupId.get(null) ?? [])]
  for (const [floorGroupId, list] of groupByFloorGroupId) {
    if (floorGroupId === null || floorGroupsById.has(floorGroupId)) {
      continue
    }
    // Keep repos visible while host project-group metadata is still loading.
    remainingRepoEntries.push(...list)
  }
  const rootEntries: ({ projectGroup: FloorGroup } | { repoEntry: [string, V] })[] = [
    ...(childGroupsByParentId.get(null) ?? []).map((floorGroup) => ({ projectGroup: floorGroup })),
    ...withRepoSectionDisplayLabels(sortRepoEntriesWithinGroup(remainingRepoEntries)).map(
      (repoEntry) => ({ repoEntry })
    )
  ]
  if (projectOrderBy === 'manual') {
    rootEntries.sort((left, right) => {
      const leftEntry =
        'projectGroup' in left
          ? { kind: 'group' as const, group: left.projectGroup }
          : left.repoEntry[1].repo
            ? { kind: 'repo' as const, repo: left.repoEntry[1].repo }
            : null
      const rightEntry =
        'projectGroup' in right
          ? { kind: 'group' as const, group: right.projectGroup }
          : right.repoEntry[1].repo
            ? { kind: 'repo' as const, repo: right.repoEntry[1].repo }
            : null
      return leftEntry && rightEntry ? compareRootFloorEntries(leftEntry, rightEntry, repoOrder) : 0
    })
  }
  for (const entry of rootEntries) {
    if ('projectGroup' in entry) {
      walkFloorGroup(entry.projectGroup, 0)
    } else {
      visit.projects([entry.repoEntry], 0)
    }
  }
}

/** Preserve the public names consumed by existing mobile builds. */
export { walkFloorGroupTree as walkProjectGroupTree }
