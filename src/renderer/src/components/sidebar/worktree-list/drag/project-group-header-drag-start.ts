import {
  getRootFloorHeaderDragKeys,
  measureRootFloorHeaderDragRects
} from './root-project-header-drop'
import type { PointerEvent } from 'react'

import {
  getFloorGroupHeaderDragBucketKey,
  measureFloorGroupHeaderDragRects,
  type FloorGroupHeaderDragBucketKey,
  type FloorGroupHeaderDragItem
} from './project-group-header-drop'
import {
  isFloorGroupHeaderActionTarget,
  isFloorGroupHeaderDragHandleTarget,
  type FloorGroupHeaderDragSession
} from './project-group-header-drag-contract'

export function createFloorGroupHeaderDragSession(args: {
  event: PointerEvent<HTMLElement>
  groupId: string
  floorGroupById: ReadonlyMap<string, FloorGroupHeaderDragItem>
  sidebarProjectGroupHeaderIdsByBucket: ReadonlyMap<
    FloorGroupHeaderDragBucketKey,
    readonly string[]
  >
  rootProjectHeaderKeys?: readonly string[]
  getScrollContainer: () => HTMLElement | null
}): FloorGroupHeaderDragSession | null {
  if (args.event.button !== 0) {
    return null
  }
  if (!isFloorGroupHeaderDragHandleTarget(args.event.target, args.event.currentTarget)) {
    return null
  }
  if (isFloorGroupHeaderActionTarget(args.event.target, args.event.currentTarget)) {
    return null
  }
  const group = args.floorGroupById.get(args.groupId)
  if (!group) {
    return null
  }
  const bucketKey = getFloorGroupHeaderDragBucketKey(group, args.floorGroupById)
  const rootFloorHeaderHostId = args.rootProjectHeaderKeys?.some((key) => key.startsWith('host:'))
    ? args.event.currentTarget.dataset.rootProjectHeaderHost
    : undefined
  const rootFloorHeaderKeys = getRootFloorHeaderDragKeys(
    args.rootProjectHeaderKeys,
    `group:${args.groupId}`,
    rootFloorHeaderHostId
  )
  const sidebarFloorGroupHeaderIds =
    rootFloorHeaderKeys ?? args.sidebarProjectGroupHeaderIdsByBucket.get(bucketKey) ?? []
  // Why: a lone group in a parent bucket cannot move without reparenting.
  if (sidebarFloorGroupHeaderIds.length <= 1) {
    return null
  }
  const container = args.getScrollContainer()
  if (!container) {
    return null
  }
  const handleEl = args.event.currentTarget
  // Delay pointer capture until promotion so ordinary clicks can still toggle collapse.
  return {
    groupId: args.groupId,
    bucketKey,
    sidebarFloorGroupHeaderIds,
    pointerId: args.event.pointerId,
    rootProjectHeaderKeys: rootFloorHeaderKeys,
    rootFloorHeaderHostId,
    headerRects: rootFloorHeaderKeys
      ? measureRootFloorHeaderDragRects(container, rootFloorHeaderKeys, rootFloorHeaderHostId).map(
          (rect) => ({
            ...rect,
            groupId: rect.key
          })
        )
      : measureFloorGroupHeaderDragRects(container, bucketKey),
    handleEl,
    startX: args.event.clientX,
    startY: args.event.clientY,
    latestPointerY: args.event.clientY,
    promoted: false
  }
}
