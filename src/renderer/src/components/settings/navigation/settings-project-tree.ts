import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  normalizeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { isFloorsHiddenHost } from '../../../../../shared/project/catalog/hidden-projects'
import type { FloorGroup } from '../../../../../shared/project/groups/project-group-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { FloorOrderBy } from '../../../../../shared/ui-chrome/ui-chrome-types'
import { walkFloorGroupTree } from '../../../../../shared/sidebar-list/sections/project-group-tree'
import type { ProjectSectionEntry } from '../../../../../shared/sidebar-list/sections/project-section-grouping'
import {
  getLogicalRepoOrderRankById,
  type ActivityItem
} from '../../../../../shared/sidebar-list/sections/project-section-order'
import type { Worktree } from '../../../../../shared/worktree/types'
import { projectGroupHookOwner } from '../../../../../shared/workspace-setup/hooks/workspace-hook-owner'
import {
  selectWorkspaceLastActivityAt,
  type ActivityStamps
} from '@/store/slices/worktrees/session/workspace-activity-stamps'
import {
  MAX_PROJECT_GROUP_HEADER_DEPTH,
  PROJECT_GROUP_HEADER_INDENT
} from '@/components/sidebar/worktree-list/rows/indentation'
import type { SettingsFloor } from './settings-project-list'
import type { SettingsFloorNavSection } from './SettingsProjectNavRow'

export const SETTINGS_NAV_BASE_PADDING = 12
export const SETTINGS_CHECKOUT_EXTRA_INDENT = 24

const EMPTY_FOLDER_COUNTS: ReadonlyMap<string, number> = new Map()
const EMPTY_SCRIPTS_ENTRIES: readonly SettingsFloorGroupScriptsEntry[] = []

export type SettingsFloorGroupScriptsEntry = { sectionId: string; group: FloorGroup }

export type SettingsFloorGroupTreeNode = {
  kind: 'group'
  group: FloorGroup
  depth: number
  /** Folder-backed hook pages belonging to this group ID (more than one when hosts share a group ID). */
  scriptsEntries: readonly SettingsFloorGroupScriptsEntry[]
  children: SettingsFloorTreeNode[]
}

export type SettingsFloorRepoTreeNode = {
  kind: 'repo'
  section: SettingsFloorNavSection
  depth: number
}

export type SettingsFloorTreeNode = SettingsFloorGroupTreeNode | SettingsFloorRepoTreeNode

export function getSettingsFloorNavPaddingStart(depth: number, extra = 0): number {
  const clampedDepth = Math.min(Math.max(0, Math.floor(depth)), MAX_PROJECT_GROUP_HEADER_DEPTH)
  return SETTINGS_NAV_BASE_PADDING + clampedDepth * PROJECT_GROUP_HEADER_INDENT + extra
}

export function getSettingsGroupSectionId(ownerId: string): string {
  return `group-${encodeURIComponent(ownerId)}`
}

function indexRepos(repos: readonly Repo[]) {
  const reposByHostAndId = new Map<string, Repo>()
  const reposById = new Map<string, Repo>()
  for (const repo of repos) {
    const hostKey = `${getRepoExecutionHostId(repo)}\0${repo.id}`
    if (!reposByHostAndId.has(hostKey)) {
      reposByHostAndId.set(hostKey, repo)
    }
    if (!reposById.has(repo.id)) {
      reposById.set(repo.id, repo)
    }
  }
  return { reposByHostAndId, reposById }
}

/** Pick the checkout the sidebar uses for a project's header: local first, then earliest catalog rank. */
function selectHeaderRepoFromIndex(
  floor: SettingsFloor,
  reposByHostAndId: ReadonlyMap<string, Repo>,
  reposById: ReadonlyMap<string, Repo>,
  repoOrder: ReadonlyMap<string, number>
): Repo | undefined {
  let bestLocal: Repo | undefined
  let bestLocalRank = Number.POSITIVE_INFINITY
  let bestAny: Repo | undefined
  let bestAnyRank = Number.POSITIVE_INFINITY

  for (const setup of floor.setups) {
    const repo =
      reposByHostAndId.get(`${setup.hostId}\0${setup.repoId}`) ?? reposById.get(setup.repoId)
    if (!repo) {
      continue
    }
    const rank = repoOrder.get(repo.id) ?? Number.POSITIVE_INFINITY
    if (setup.hostId === LOCAL_EXECUTION_HOST_ID && (!bestLocal || rank < bestLocalRank)) {
      bestLocal = repo
      bestLocalRank = rank
    }
    if (!bestAny || rank < bestAnyRank) {
      bestAny = repo
      bestAnyRank = rank
    }
  }
  return bestLocal ?? bestAny
}

/** Pre-index repos once so multi-project header lookups stay linear. */
export function createSettingsFloorHeaderRepoLookup(
  repos: readonly Repo[]
): (floor: SettingsFloor) => Repo | undefined {
  const { reposByHostAndId, reposById } = indexRepos(repos)
  const repoOrder = getLogicalRepoOrderRankById(repos.map((repo) => repo.id))
  return (floor) => selectHeaderRepoFromIndex(floor, reposByHostAndId, reposById, repoOrder)
}

function getFloorActivityItems(
  floor: SettingsFloor,
  repoLastActivityAt: ReadonlyMap<string, number> | undefined
): ActivityItem[] {
  if (!repoLastActivityAt?.size) {
    return []
  }
  let maxActivityAt = Number.NEGATIVE_INFINITY
  for (const setup of floor.setups) {
    const activityAt = repoLastActivityAt.get(setup.repoId)
    if (activityAt !== undefined && activityAt > maxActivityAt) {
      maxActivityAt = activityAt
    }
  }
  return maxActivityAt !== Number.NEGATIVE_INFINITY ? [{ lastActivityAt: maxActivityAt }] : []
}

type SettingsWalkEntry = ProjectSectionEntry<ActivityItem, Repo> & {
  section: SettingsFloorNavSection
}

export function buildSettingsFloorTree(args: {
  repoSections: readonly SettingsFloorNavSection[]
  repos: readonly Repo[]
  projectGroups: readonly FloorGroup[]
  hookSettingsGroups: readonly FloorGroup[]
  projectOrderBy?: FloorOrderBy
  repoLastActivityAt?: ReadonlyMap<string, number>
}): SettingsFloorTreeNode[] {
  const { reposByHostAndId, reposById } = indexRepos(args.repos)
  const repoOrder = getLogicalRepoOrderRankById(args.repos.map((repo) => repo.id))
  const floorOrderBy = args.projectOrderBy ?? 'manual'

  // Preserve every host-scoped Scripts page even when two hosts share the same group ID.
  const scriptsEntriesByGroupId = new Map<string, SettingsFloorGroupScriptsEntry[]>()
  const seenOwnerIds = new Set<string>()
  for (const group of args.hookSettingsGroups) {
    const owner = projectGroupHookOwner(group)
    if (!owner || seenOwnerIds.has(owner.id)) {
      continue
    }
    seenOwnerIds.add(owner.id)
    const entry = { sectionId: getSettingsGroupSectionId(owner.id), group }
    const existing = scriptsEntriesByGroupId.get(group.id)
    if (existing) {
      existing.push(entry)
    } else {
      scriptsEntriesByGroupId.set(group.id, [entry])
    }
  }

  const entries: [string, SettingsWalkEntry][] = []
  for (const section of args.repoSections) {
    if (!section.project) {
      continue
    }
    entries.push([
      section.id,
      {
        label: section.title,
        items:
          floorOrderBy === 'recent'
            ? getFloorActivityItems(section.project, args.repoLastActivityAt)
            : [],
        repo: selectHeaderRepoFromIndex(section.project, reposByHostAndId, reposById, repoOrder),
        repoIds: new Set(section.project.setups.map((setup) => setup.repoId)),
        section
      }
    ])
  }

  const roots: SettingsFloorTreeNode[] = []
  const groupStack: { depth: number; children: SettingsFloorTreeNode[] }[] = []
  const appendAtDepth = (depth: number, node: SettingsFloorTreeNode): void => {
    while (groupStack.length > 0 && (groupStack.at(-1)?.depth ?? -1) >= depth) {
      groupStack.pop()
    }
    ;(groupStack.at(-1)?.children ?? roots).push(node)
  }

  walkFloorGroupTree(
    {
      entries,
      projectGroups: args.projectGroups,
      folderCountByGroupId: EMPTY_FOLDER_COUNTS,
      hideEmptyGroups: false,
      projectOrderBy: floorOrderBy,
      repoOrder
    },
    {
      group: (group, depth) => {
        const node: SettingsFloorGroupTreeNode = {
          kind: 'group',
          group,
          depth,
          scriptsEntries: scriptsEntriesByGroupId.get(group.id) ?? EMPTY_SCRIPTS_ENTRIES,
          children: []
        }
        appendAtDepth(depth, node)
        groupStack.push({ depth, children: node.children })
        return true
      },
      projects: (floorEntries, depth) => {
        for (const [, entry] of floorEntries) {
          appendAtDepth(depth, { kind: 'repo', section: entry.section, depth })
        }
      }
    }
  )

  return roots
}

/** Compute max non-archived visible-host worktree activity timestamp per repo from a store snapshot. */
export function collectRepoLastActivityAt(
  repos: readonly Repo[],
  worktreesByRepo: Readonly<
    Record<
      string,
      readonly Pick<Worktree, 'id' | 'hostId' | 'isArchived' | 'lastActivityAt'>[] | undefined
    >
  >,
  worktreeActivityStamps: ActivityStamps
): Map<string, number> {
  const activityByRepoId = new Map<string, number>()
  const visibleHostsByRepoId = new Map<string, Set<ExecutionHostId>>()
  for (const repo of repos) {
    const repoHostId = getRepoExecutionHostId(repo)
    if (isFloorsHiddenHost(repoHostId)) {
      continue
    }
    let hosts = visibleHostsByRepoId.get(repo.id)
    if (!hosts) {
      hosts = new Set()
      visibleHostsByRepoId.set(repo.id, hosts)
    }
    hosts.add(repoHostId)
  }
  for (const [repoId, visibleHosts] of visibleHostsByRepoId) {
    let max = Number.NEGATIVE_INFINITY
    for (const worktree of worktreesByRepo[repoId] ?? []) {
      if (worktree.isArchived) {
        continue
      }
      const worktreeHostId = normalizeExecutionHostId(worktree.hostId)
      if (
        worktreeHostId !== null
          ? isFloorsHiddenHost(worktreeHostId) || !visibleHosts.has(worktreeHostId)
          : !visibleHosts.has(LOCAL_EXECUTION_HOST_ID) && visibleHosts.size !== 1
      ) {
        continue
      }
      const stamp = selectWorkspaceLastActivityAt(worktreeActivityStamps, worktree)
      if (stamp > max) {
        max = stamp
      }
    }
    if (max !== Number.NEGATIVE_INFINITY) {
      activityByRepoId.set(repoId, max)
    }
  }
  return activityByRepoId
}

/** Map each section inside a group (repos and Scripts pages) to the ancestor group IDs enclosing it. */
export function buildSettingsFloorGroupAncestors(
  nodes: readonly SettingsFloorTreeNode[]
): Map<string, readonly string[]> {
  const ancestorsBySectionId = new Map<string, readonly string[]>()
  const visit = (children: readonly SettingsFloorTreeNode[], path: readonly string[]): void => {
    for (const node of children) {
      if (node.kind === 'group') {
        const nextPath = [...path, node.group.id]
        for (const entry of node.scriptsEntries) {
          ancestorsBySectionId.set(entry.sectionId, nextPath)
        }
        visit(node.children, nextPath)
      } else if (path.length > 0) {
        ancestorsBySectionId.set(node.section.id, path)
      }
    }
  }
  visit(nodes, [])
  return ancestorsBySectionId
}
