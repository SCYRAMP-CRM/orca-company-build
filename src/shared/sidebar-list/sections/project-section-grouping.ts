// The desktop sidebar's Project sections; the paired phone calls these same functions.
import type { FloorOrderBy } from '../../ui-chrome/ui-chrome-types'
import { orderFloorSections, type ActivityItem } from './project-section-order'
import {
  buildFloorGroupingIndex,
  getFloorGroupingForRepo,
  getFloorHeaderRevealTarget,
  isCheckoutScopedFloorSetup,
  type FloorGroupingIndex,
  type FloorGroupingModel,
  type FloorHeaderRevealTarget,
  type FloorSectionEntry,
  type FloorSectionModel,
  type FloorSectionFloor,
  type FloorSectionRepo,
  type FloorSectionSetup
} from './project-grouping-index'

export {
  buildFloorGroupingIndex as buildProjectGroupingIndex,
  getFloorGroupingForRepo as getProjectGroupingForRepo,
  getFloorHeaderRevealTarget as getProjectHeaderRevealTarget,
  isCheckoutScopedFloorSetup as isCheckoutScopedProjectSetup,
  type FloorGroupingIndex as ProjectGroupingIndex,
  type FloorGroupingModel as ProjectGroupingModel,
  type FloorHeaderRevealTarget as ProjectHeaderRevealTarget,
  type FloorSectionEntry as ProjectSectionEntry,
  type FloorSectionModel as ProjectSectionModel,
  type FloorSectionFloor as ProjectSectionProject,
  type FloorSectionRepo as ProjectSectionRepo,
  type FloorSectionSetup as ProjectSectionSetup
}

/** Actual membership, independent of where a lineage occurrence is displayed. */
export function buildFloorOwnershipIndex<Item, R extends FloorSectionRepo>(args: {
  items: readonly Item[]
  repoIdOf: (item: Item) => string
  repoMap: ReadonlyMap<string, R>
  projectIndex: FloorGroupingIndex | null
}): Map<string, { items: Item[]; repoIds: Set<string> }> {
  const ownership = new Map<string, { items: Item[]; repoIds: Set<string> }>()
  for (const item of args.items) {
    const repoId = args.repoIdOf(item)
    const key = getFloorGroupingForRepo(repoId, args.repoMap, args.projectIndex).key
    let entry = ownership.get(key)
    if (!entry) {
      entry = { items: [], repoIds: new Set<string>() }
      ownership.set(key, entry)
    }
    entry.items.push(item)
    entry.repoIds.add(repoId)
  }
  return ownership
}

function addItemToFloorSection<Item, R extends FloorSectionRepo>(
  sections: Map<string, FloorSectionEntry<Item, R>>,
  item: Item,
  repoId: string,
  repoMap: ReadonlyMap<string, R>,
  floorIndex: FloorGroupingIndex | null
): void {
  const grouping = getFloorGroupingForRepo(repoId, repoMap, floorIndex)
  let section = sections.get(grouping.key)
  if (!section) {
    section = { label: grouping.label, items: [], repo: grouping.repo, repoIds: new Set() }
    sections.set(grouping.key, section)
  }
  section.items.push(item)
  section.repoIds.add(repoId)
}

/** Open empty repo sections; requireRepo skips missing catalog IDs instead of showing Unknown. */
function ensureFloorSectionForRepo<Item, R extends FloorSectionRepo>(
  sections: Map<string, FloorSectionEntry<Item, R>>,
  repoId: string,
  repoMap: ReadonlyMap<string, R>,
  floorIndex: FloorGroupingIndex | null,
  options: { requireRepo?: boolean; fallbackRepo?: R } = {}
): void {
  const grouping = getFloorGroupingForRepo(repoId, repoMap, floorIndex)
  if (options.requireRepo && !grouping.repo) {
    return
  }
  const section = sections.get(grouping.key)
  if (section) {
    section.repoIds.add(repoId)
    return
  }
  sections.set(grouping.key, {
    label: grouping.label,
    items: [],
    repo: grouping.repo ?? options.fallbackRepo,
    repoIds: new Set([repoId])
  })
}

/** Build unlabelled sections: rows, placeholders, notice repos (with catalog fallback), then pending workspace repos.
 * Header order is applied here; withRepoSectionDisplayLabels supplies labels. */
export function buildFloorSections<Item extends ActivityItem, R extends FloorSectionRepo>(args: {
  items: readonly Item[]
  repoIdOf: (item: Item) => string
  displayRepoIdOf?: (item: Item) => string
  repoMap: ReadonlyMap<string, R>
  projectIndex: FloorGroupingIndex | null
  placeholderRepoIds: Iterable<string>
  noticeRepos?: Iterable<readonly [string, R | undefined]>
  pendingRepoIds?: Iterable<string>
  repoOrder: ReadonlyMap<string, number> | undefined
  projectOrderBy: FloorOrderBy
}): [string, FloorSectionEntry<Item, R>][] {
  const { repoMap, projectIndex } = args
  const sections = new Map<string, FloorSectionEntry<Item, R>>()
  let anyRehomed = false
  for (let i = 0; i < args.items.length; i += 1) {
    const item = args.items[i]
    const repoId = args.repoIdOf(item)
    const displayRepoId = args.displayRepoIdOf ? args.displayRepoIdOf(item) : repoId
    if (displayRepoId !== repoId) {
      anyRehomed = true
    }
    addItemToFloorSection(sections, item, displayRepoId, repoMap, projectIndex)
  }
  // Repos may precede scans; ignore stale placeholder IDs instead of rendering Unknown headers.
  for (const repoId of args.placeholderRepoIds) {
    ensureFloorSectionForRepo(sections, repoId, repoMap, projectIndex, { requireRepo: true })
  }
  // Pinned worktrees leave natural groups, but actionable notices still need project sections.
  if (args.noticeRepos) {
    for (const [repoId, fallbackRepo] of args.noticeRepos) {
      ensureFloorSectionForRepo(sections, repoId, repoMap, projectIndex, { fallbackRepo })
    }
  }
  // Ensure a section for first-workspace creation so its pending row is not dropped.
  if (args.pendingRepoIds) {
    for (const repoId of args.pendingRepoIds) {
      ensureFloorSectionForRepo(sections, repoId, repoMap, projectIndex)
    }
  }
  if (anyRehomed) {
    const ownership = buildFloorOwnershipIndex(args)
    for (const [key, section] of sections) {
      section.activityItems = ownership.get(key)?.items ?? []
    }
  } else {
    for (const section of sections.values()) {
      section.activityItems = section.items
    }
  }
  return orderFloorSections(sections, repoMap, args.repoOrder, args.projectOrderBy)
}

/** Preserve the public names consumed by existing mobile builds. */
export { buildFloorSections as buildProjectSections }
