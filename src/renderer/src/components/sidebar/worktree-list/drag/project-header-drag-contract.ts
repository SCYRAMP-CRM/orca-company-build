import type { RootFloorHeaderDrag } from './root-project-header-drop'
import type { PointerEvent } from 'react'

import type { FloorHeaderDragBucketKey, FloorHeaderDragRect } from './project-header-drop'
import type { Repo } from '../../../../../../shared/repository/repo-types'

export type RepoDragState = {
  draggingRepoId: string | null
  dropIndex: number | null
  dropIndicatorY: number | null
}

export const INITIAL_REPO_DRAG_STATE: RepoDragState = {
  draggingRepoId: null,
  dropIndex: null,
  dropIndicatorY: null
}

export type UseRepoHeaderDragArgs = RootFloorHeaderDrag & {
  orderedRepoIds: string[]
  sidebarRepoHeaderIdsByBucket: ReadonlyMap<FloorHeaderDragBucketKey, readonly string[]>
  repoById: ReadonlyMap<string, Repo>
  getLiveRepos: () => readonly Repo[]
  usesFloorGroupOrdering: boolean
  onCommitRepoOrder: (orderedIds: string[]) => void
  onCommitFloorGroupOrder: (floor: Repo, floorGroupId: string | null, order: number) => void
  getScrollContainer: () => HTMLElement | null
}

export type RepoHeaderDragController = {
  state: RepoDragState
  onHandlePointerDown: (event: PointerEvent<HTMLElement>, repo: Repo) => void
}

export type FloorHeaderDragSession = {
  // Why the row, not its id: a twin on another host shares the id.
  repo: Repo
  bucketKey: FloorHeaderDragBucketKey
  sidebarRepoHeaderIds: readonly string[]
  rootProjectHeaderKeys?: readonly string[]
  rootFloorHeaderHostId?: string
  pointerId: number
  headerRects: FloorHeaderDragRect[]
  handleEl: HTMLElement
  startX: number
  startY: number
  latestPointerY: number
  promoted: boolean
}

export const PROJECT_HEADER_DRAG_THRESHOLD_PX = 4

const REPO_HEADER_DRAG_HANDLE_SELECTOR = '[data-repo-header-drag-handle]'

// Shared with project-group headers: both reuse ProjectHeaderActions markup.
export const REPO_HEADER_ACTION_SELECTOR =
  '[data-repo-header-actions], [data-repo-header-action], [data-repo-header-collapse-affordance], button, a, input, textarea, select, [contenteditable=""], [contenteditable="true"]'

export function isFloorHeaderDragHandleTarget(
  target: EventTarget | null,
  currentTarget: HTMLElement
): boolean {
  // SVG icons are Elements too; allow dragging by the project icon.
  if (!(target instanceof Element)) {
    return false
  }
  const dragHandle = target.closest(REPO_HEADER_DRAG_HANDLE_SELECTOR)
  return dragHandle !== null && currentTarget.contains(dragHandle)
}

export function isRepoHeaderActionTarget(
  target: EventTarget | null,
  currentTarget: HTMLElement
): boolean {
  // SVG action icons must not arm a header drag.
  if (!(target instanceof Element) || target === currentTarget) {
    return false
  }
  return currentTarget.contains(target) && target.closest(REPO_HEADER_ACTION_SELECTOR) !== null
}
