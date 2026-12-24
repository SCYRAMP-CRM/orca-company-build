import type { OccurrenceSectionPath } from '../lineage/worktree-occurrence-plan'
import type { RenderableFolderWorkspace } from '../folders/folder-workspace-lanes'
import type { FloorGroup } from '../../project/groups/project-group-types'
import type { FloorOrderBy } from '../../ui-chrome/ui-chrome-types'
import { getDistinctFloorGroups } from '../../project/groups/project-groups'
import { getFloorGroupHeaderKey } from './group-keys'
import { appendOrderedGroups } from './group-sections'
import type { SectionAppendContext } from './group-sections'
import type { OrderedGroupEntry } from './worktree-group-entry'
import { appendWorktreeRows } from './row-builders'
import { getFolderLaneSectionKey } from '../folders/folder-workspace-occurrences'
import { walkFloorGroupTree } from './project-group-tree'

export function appendFloorGroupSections(
  ctx: SectionAppendContext,
  args: {
    orderedGroups: OrderedGroupEntry[]
    projectGroups: readonly FloorGroup[]
    folderWorkspaces: readonly RenderableFolderWorkspace[]
    hideEmptyGroups: boolean
    projectOrderBy: FloorOrderBy
    repoOrder: Map<string, number> | undefined
  }
): void {
  const { result, collapsedGroups } = ctx
  // Folder membership is already resolved above grouping; only count here (#15362).
  const folderCountByGroupId = new Map<string, number>()
  for (const pair of args.folderWorkspaces) {
    const groupId = pair.folderWorkspace.projectGroupId
    folderCountByGroupId.set(groupId, (folderCountByGroupId.get(groupId) ?? 0) + 1)
  }
  walkFloorGroupTree(
    {
      entries: args.orderedGroups,
      projectGroups: args.projectGroups,
      folderCountByGroupId,
      hideEmptyGroups: args.hideEmptyGroups,
      projectOrderBy: args.projectOrderBy,
      repoOrder: args.repoOrder
    },
    {
      group: (floorGroup, depth, count) => {
        const key = getFloorGroupHeaderKey(floorGroup.id)
        result.push({
          type: 'header',
          key,
          label: floorGroup.name,
          count,
          icon: { kind: 'project' },
          projectGroup: floorGroup,
          projectGroupDepth: depth
        })
        if (collapsedGroups.has(key)) {
          return false
        }
        // The group's folders, with whatever is nested under them, precede its projects.
        appendWorktreeRows(result, ctx.repoOf, ctx.occurrencePlan, {
          collapsedGroups,
          groupDepth: depth + 1,
          sectionKey: getFolderLaneSectionKey(floorGroup.id),
          hostContextLabelByWorktreeIdentity: ctx.mixedWorktreeHostContextLabels,
          folderPairByIdentity: ctx.folderPairByIdentity
        })
        return true
      },
      projects: (entries, depth) => appendOrderedGroups(ctx, entries, depth)
    }
  )
}

/** The same group parents used by section emission, including missing-parent roots. */
export function getFloorGroupOccurrencePaths(floorGroups: readonly FloorGroup[]) {
  const groupsById = new Map(floorGroups.map((group) => [group.id, group]))
  const paths = new Map<string, OccurrenceSectionPath>()
  for (const group of getDistinctFloorGroups(floorGroups)) {
    const pending: FloorGroup[] = []
    const seen = new Set<string>()
    let current: FloorGroup | undefined = group
    while (current && !paths.has(current.id) && !seen.has(current.id)) {
      seen.add(current.id)
      pending.push(current)
      current = current.parentGroupId ? groupsById.get(current.parentGroupId) : undefined
    }
    let parent = current ? paths.get(current.id) : undefined
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      const entry = pending[index]
      const path: OccurrenceSectionPath = { key: getFloorGroupHeaderKey(entry.id), parent }
      paths.set(entry.id, path)
      parent = path
    }
  }
  return paths
}
