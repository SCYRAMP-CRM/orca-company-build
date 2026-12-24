import {
  getRootFloorHeaderDragKeys,
  measureRootFloorHeaderDragRects
} from './root-project-header-drop'
import type { PointerEvent } from 'react'

import {
  getFloorHeaderDragBucketKey,
  measureFloorHeaderDragRects,
  type FloorHeaderDragBucketKey
} from './project-header-drop'
import {
  isFloorHeaderDragHandleTarget,
  isRepoHeaderActionTarget,
  type FloorHeaderDragSession
} from './project-header-drag-contract'
import type { Repo } from '../../../../../../shared/repository/repo-types'

export function createFloorHeaderDragSession(args: {
  event: PointerEvent<HTMLElement>
  repo: Repo
  sidebarRepoHeaderIdsByBucket: ReadonlyMap<FloorHeaderDragBucketKey, readonly string[]>
  rootProjectHeaderKeys?: readonly string[]
  getScrollContainer: () => HTMLElement | null
}): FloorHeaderDragSession | null {
  if (args.event.button !== 0) {
    return null
  }
  if (!isFloorHeaderDragHandleTarget(args.event.target, args.event.currentTarget)) {
    return null
  }
  if (isRepoHeaderActionTarget(args.event.target, args.event.currentTarget)) {
    return null
  }
  const bucketKey = getFloorHeaderDragBucketKey(args.repo)
  const rootFloorHeaderHostId = args.rootProjectHeaderKeys?.some((key) => key.startsWith('host:'))
    ? args.event.currentTarget.dataset.rootProjectHeaderHost
    : undefined
  const rootFloorHeaderKeys = getRootFloorHeaderDragKeys(
    args.rootProjectHeaderKeys,
    `repo:${args.repo.id}`,
    rootFloorHeaderHostId
  )
  const sidebarRepoHeaderIds =
    rootFloorHeaderKeys ?? args.sidebarRepoHeaderIdsByBucket.get(bucketKey) ?? []
  // A lone project cannot move within its bucket; preserve the collapse click instead.
  if (sidebarRepoHeaderIds.length <= 1) {
    return null
  }
  const container = args.getScrollContainer()
  if (!container) {
    return null
  }
  const handleEl = args.event.currentTarget
  // Delay pointer capture until promotion so ordinary clicks can still toggle collapse.
  return {
    repo: args.repo,
    bucketKey,
    sidebarRepoHeaderIds,
    pointerId: args.event.pointerId,
    rootProjectHeaderKeys: rootFloorHeaderKeys,
    rootFloorHeaderHostId,
    headerRects: rootFloorHeaderKeys
      ? measureRootFloorHeaderDragRects(container, rootFloorHeaderKeys, rootFloorHeaderHostId).map(
          (rect) => ({
            ...rect,
            repoId: rect.key
          })
        )
      : measureFloorHeaderDragRects(container, bucketKey),
    handleEl,
    startX: args.event.clientX,
    startY: args.event.clientY,
    latestPointerY: args.event.clientY,
    promoted: false
  }
}
