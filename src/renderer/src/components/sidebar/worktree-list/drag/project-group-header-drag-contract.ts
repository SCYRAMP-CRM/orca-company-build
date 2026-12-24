import type { RootFloorHeaderDrag } from './root-project-header-drop'
import type { PointerEvent } from 'react'

import type {
  FloorGroupHeaderDragBucketKey,
  FloorGroupHeaderDragItem,
  FloorGroupHeaderDragRect
} from './project-group-header-drop'
import { REPO_HEADER_ACTION_SELECTOR } from './project-header-drag-contract'

export type FloorGroupDragState = {
  draggingGroupId: string | null
  dropIndex: number | null
  dropIndicatorY: number | null
  /** How far each other row slides to open the drop gap; only with a floating preview. */
  previewOffsetsById?: ReadonlyMap<string, number>
}

export const INITIAL_PROJECT_GROUP_DRAG_STATE: FloorGroupDragState = {
  draggingGroupId: null,
  dropIndex: null,
  dropIndicatorY: null
}

export type UseFloorGroupHeaderDragArgs = RootFloorHeaderDrag & {
  sidebarProjectGroupHeaderIdsByBucket: ReadonlyMap<
    FloorGroupHeaderDragBucketKey,
    readonly string[]
  >
  floorGroupById: ReadonlyMap<string, FloorGroupHeaderDragItem>
  onCommitFloorGroupTabOrder: (groupId: string, tabOrder: number) => void
  getScrollContainer: () => HTMLElement | null
  /** Drag a floating copy of the row, as workspace rows do, rather than lifting it in place. */
  floatingPreview?: boolean
}

export type FloorGroupHeaderDragController = {
  state: FloorGroupDragState
  onHandlePointerDown: (event: PointerEvent<HTMLElement>, groupId: string) => void
}

export type FloorGroupHeaderDragSession = {
  groupId: string
  bucketKey: FloorGroupHeaderDragBucketKey
  sidebarFloorGroupHeaderIds: readonly string[]
  rootProjectHeaderKeys?: readonly string[]
  rootFloorHeaderHostId?: string
  pointerId: number
  headerRects: FloorGroupHeaderDragRect[]
  handleEl: HTMLElement
  startX: number
  startY: number
  latestPointerY: number
  promoted: boolean
}

export const PROJECT_GROUP_HEADER_DRAG_THRESHOLD_PX = 4

const PROJECT_GROUP_HEADER_DRAG_HANDLE_SELECTOR = '[data-project-group-header-drag-handle]'

export function isFloorGroupHeaderDragHandleTarget(
  target: EventTarget | null,
  currentTarget: HTMLElement
): boolean {
  // SVG icons are Elements too; allow dragging by the group icon.
  if (!(target instanceof Element)) {
    return false
  }
  const dragHandle = target.closest(PROJECT_GROUP_HEADER_DRAG_HANDLE_SELECTOR)
  return dragHandle !== null && currentTarget.contains(dragHandle)
}

export function isFloorGroupHeaderActionTarget(
  target: EventTarget | null,
  currentTarget: HTMLElement
): boolean {
  // SVG action icons must not arm a header drag.
  if (!(target instanceof Element) || target === currentTarget) {
    return false
  }
  return currentTarget.contains(target) && target.closest(REPO_HEADER_ACTION_SELECTOR) !== null
}
