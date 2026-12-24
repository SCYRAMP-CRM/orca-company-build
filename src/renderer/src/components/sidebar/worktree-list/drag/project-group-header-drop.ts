import { measureSidebarHeaderDragRect } from './sidebar-header-drag-geometry'
import {
  computeWorktreeSidebarHeaderDropPreview,
  type WorktreeSidebarHeaderDropPreview
} from './worktree-sidebar-header-drop-preview'
import type { Row } from '../../../../../../shared/sidebar-list/row-types'
import type { FloorGroup } from '../../../../../../shared/project/groups/project-group-types'

export type FloorGroupHeaderDragBucketKey = string

export type FloorGroupHeaderDragRect = {
  groupId: string
  bucketKey: FloorGroupHeaderDragBucketKey
  // Index among sibling Project Group headers in the row model, not mounted DOM.
  headerIndex: number
  top: number
  bottom: number
  sectionBottom?: number
}

export type FloorGroupHeaderDropPreview = WorktreeSidebarHeaderDropPreview

/** What the drag reads of a header: its bucket and its order. The Bots section's rows reuse it. */
export type FloorGroupHeaderDragItem = Pick<FloorGroup, 'parentGroupId' | 'tabOrder'>

export type FloorGroupTabOrderUpdate = {
  groupId: string
  tabOrder: number
}

export const ROOT_PROJECT_GROUP_HEADER_BUCKET = 'root'

type SidebarFloorGroupHeader = FloorGroup | { id: null } | undefined

function isConcreteFloorGroup(floorGroup: SidebarFloorGroupHeader): floorGroup is FloorGroup {
  return typeof floorGroup?.id === 'string'
}

export function getFloorGroupHeaderDragBucketKey(
  group: Pick<FloorGroup, 'parentGroupId'>,
  floorGroupById?: ReadonlyMap<string, FloorGroupHeaderDragItem>
): FloorGroupHeaderDragBucketKey {
  const parentGroupId = group.parentGroupId ?? null
  if (!parentGroupId) {
    return ROOT_PROJECT_GROUP_HEADER_BUCKET
  }
  if (floorGroupById && !floorGroupById.has(parentGroupId)) {
    return ROOT_PROJECT_GROUP_HEADER_BUCKET
  }
  return `parent:${parentGroupId}`
}

export function getSidebarOrderedFloorGroupHeaderIdsByBucket(
  rows: readonly Row[],
  floorGroupById?: ReadonlyMap<string, FloorGroup>
): Map<FloorGroupHeaderDragBucketKey, string[]> {
  const buckets = new Map<FloorGroupHeaderDragBucketKey, string[]>()
  for (const row of rows) {
    if (
      row.type !== 'header' ||
      row.repo ||
      row.repeated ||
      !isConcreteFloorGroup(row.projectGroup)
    ) {
      continue
    }
    const bucketKey = getFloorGroupHeaderDragBucketKey(row.projectGroup, floorGroupById)
    const list = buckets.get(bucketKey) ?? []
    list.push(row.projectGroup.id)
    buckets.set(bucketKey, list)
  }
  return buckets
}

export function mapSidebarFloorGroupDropIndexToSiblingInsertIndex(args: {
  sidebarDropIndex: number
  sourceIndex: number
  siblingCount: number
}): number {
  // Convert the row-model insertion slot to the sibling list with the dragged header removed.
  const adjustedDropIndex =
    args.sourceIndex >= 0 && args.sidebarDropIndex > args.sourceIndex
      ? args.sidebarDropIndex - 1
      : args.sidebarDropIndex
  return Math.max(0, Math.min(args.siblingCount, adjustedDropIndex))
}

export function getFloorGroupTabOrderUpdatesForSidebarDrop(args: {
  sidebarFloorGroupHeaderIds: readonly string[]
  draggedGroupId: string
  sidebarDropIndex: number
  floorGroupById: ReadonlyMap<string, FloorGroupHeaderDragItem>
}): FloorGroupTabOrderUpdate[] {
  const sourceIndex = args.sidebarFloorGroupHeaderIds.indexOf(args.draggedGroupId)
  if (sourceIndex === -1) {
    return []
  }
  const siblingIds = args.sidebarFloorGroupHeaderIds.filter(
    (groupId) => groupId !== args.draggedGroupId
  )
  const siblingDropIndex = mapSidebarFloorGroupDropIndexToSiblingInsertIndex({
    sidebarDropIndex: args.sidebarDropIndex,
    sourceIndex,
    siblingCount: siblingIds.length
  })
  const sourceIndexInSiblings = Math.min(sourceIndex, siblingIds.length)
  if (siblingDropIndex === sourceIndexInSiblings) {
    return []
  }

  const orderedIds = siblingIds.slice()
  orderedIds.splice(siblingDropIndex, 0, args.draggedGroupId)

  const updates: FloorGroupTabOrderUpdate[] = []
  for (const [index, groupId] of orderedIds.entries()) {
    const group = args.floorGroupById.get(groupId)
    if (!group) {
      continue
    }
    // Equal legacy ranks require updating the full order to represent an interior insertion.
    if (group.tabOrder !== index) {
      updates.push({ groupId, tabOrder: index })
    }
  }
  return updates
}

export function measureFloorGroupHeaderDragRects(
  container: HTMLElement,
  bucketKey?: FloorGroupHeaderDragBucketKey
): FloorGroupHeaderDragRect[] {
  const containerRect = container.getBoundingClientRect()
  const rects: FloorGroupHeaderDragRect[] = []
  container.querySelectorAll<HTMLElement>('[data-project-group-header-id]').forEach((element) => {
    const groupId = element.getAttribute('data-project-group-header-id')
    const elementBucketKey = element.getAttribute('data-project-group-header-bucket')
    const rawHeaderIndex = element.getAttribute('data-project-group-header-index')
    const headerIndex = rawHeaderIndex === null ? Number.NaN : Number(rawHeaderIndex)
    if (!groupId || !elementBucketKey || !Number.isFinite(headerIndex)) {
      return
    }
    if (bucketKey !== undefined && elementBucketKey !== bucketKey) {
      return
    }
    rects.push({
      groupId,
      bucketKey: elementBucketKey,
      headerIndex,
      ...measureSidebarHeaderDragRect(
        element,
        container,
        containerRect,
        'data-project-group-header-section-end'
      )
    })
  })
  rects.sort((left, right) => left.top - right.top)
  return rects
}

export function computeFloorGroupHeaderDropPreview(args: {
  pointerY: number
  containerTop: number
  scrollTop: number
  rects: readonly FloorGroupHeaderDragRect[]
  sidebarFloorGroupHeaderIds: readonly string[]
  contentBottom?: number
}): FloorGroupHeaderDropPreview | null {
  const { rects, sidebarFloorGroupHeaderIds } = args
  return computeWorktreeSidebarHeaderDropPreview({
    pointerY: args.pointerY,
    containerTop: args.containerTop,
    scrollTop: args.scrollTop,
    rects,
    headerCount: sidebarFloorGroupHeaderIds.length,
    getId: (rect) => rect.groupId,
    contentBottom: args.contentBottom
  })
}
