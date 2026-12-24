import { enqueueRootFloorOrderForSidebarDrop } from './root-project-order-commit'
import { useCallback, useEffect, useMemo } from 'react'
import type React from 'react'
import { useAppStore } from '@/store'
import '@/store/project-groups/project-group-owner-routing'
import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { FloorGroup } from '../../../../../../shared/project/groups/project-group-types'
import type { FloorOrderBy } from '../../../../../../shared/ui-chrome/ui-chrome-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'
import type { Row, WorktreeGroupBy } from '../../../../../../shared/sidebar-list/row-types'
import type { RenderRow } from '../listing/render-row'
import {
  getFloorGroupHeaderSectionEndByGroupId,
  getRootFloorHeaderSectionEndByKey,
  getRepoHeaderSectionEndByRepoId
} from '../viewport/worktree-header-section-boundaries'
import { useHostHeaderDrag } from './host-header-drag'
import { useRepoHeaderDrag } from './project-header-drag'
import { getSidebarOrderedRepoHeaderIdsByBucket } from './project-header-drop'
import { useFloorGroupHeaderDrag } from './project-group-header-drag'
import { getSidebarOrderedFloorGroupHeaderIdsByBucket } from './project-group-header-drop'
import {
  getRootFloorHeaderCountByOccurrenceKey,
  getSidebarRootFloorHeaderKeys
} from './root-project-header-drop'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'

const getAppStoreState = (): ReturnType<typeof useAppStore.getState> => useAppStore.getState()
const readLiveRepos = (): readonly Repo[] => getAppStoreState().repos

const EMPTY_BUCKET_MAP = new Map<string, string[]>()
const EMPTY_INDEX_MAP = new Map<string, number>()
const EMPTY_STRING_MAP = new Map<string, string>()
const EMPTY_PROJECT_GROUP_MAP = new Map<string, FloorGroup>()
const EMPTY_OWNER_HOST_MAP = new Map<string, ExecutionHostId | null>()

export type WorktreeSidebarHeaderDrag = ReturnType<typeof useWorktreeSidebarHeaderDrag>

function indexById(byBucket: ReadonlyMap<string, readonly string[]>): Map<string, number> {
  if (byBucket.size === 0) {
    return EMPTY_INDEX_MAP
  }
  const map = new Map<string, number>()
  for (const ids of byBucket.values()) {
    ids.forEach((id, index) => {
      map.set(id, index)
    })
  }
  return map
}

function bucketById(byBucket: ReadonlyMap<string, readonly string[]>): Map<string, string> {
  if (byBucket.size === 0) {
    return EMPTY_STRING_MAP
  }
  const map = new Map<string, string>()
  for (const [bucketKey, ids] of byBucket) {
    for (const id of ids) {
      map.set(id, bucketKey)
    }
  }
  return map
}

export function useWorktreeSidebarHeaderDrag(args: {
  rows: HostSectionRow[]
  renderRows: readonly RenderRow[]
  firstHeaderIndex: number
  allRepoIds: string[]
  repoMap: Map<string, Repo>
  projectGroups: readonly FloorGroup[]
  groupBy: WorktreeGroupBy
  projectOrderBy: FloorOrderBy
  scrollRef: React.RefObject<HTMLDivElement | null>
  onReorderHostSections: (orderedHostIds: ExecutionHostId[]) => void
  onHostDragActiveChange: (active: boolean) => void
  onScrollIntent: () => void
}) {
  const {
    rows,
    renderRows,
    firstHeaderIndex,
    allRepoIds,
    repoMap,
    projectGroups,
    groupBy,
    projectOrderBy,
    scrollRef,
    onReorderHostSections,
    onHostDragActiveChange,
    onScrollIntent
  } = args
  const { reorderRepos, moveProjectToGroup, updateProjectGroup } = getAppStoreState()
  const hasFloorGroups = projectGroups.length > 0
  const canReorderRepoHeaders = groupBy === 'repo' && projectOrderBy === 'manual'
  const canReorderFloorGroupHeaders = groupBy === 'repo' && hasFloorGroups
  const rootFloorHeaderKeys = useMemo(
    () =>
      hasFloorGroups
        ? getSidebarRootFloorHeaderKeys(
            projectOrderBy === 'recent'
              ? rows.filter(
                  (row) => row.type === 'host-header' || (row.type === 'header' && !row.repo)
                )
              : rows
          )
        : undefined,
    [hasFloorGroups, projectOrderBy, rows]
  )
  const floorGroupByIdForHeaderDrag = useMemo(
    () =>
      hasFloorGroups
        ? new Map(projectGroups.map((group) => [group.id, group]))
        : EMPTY_PROJECT_GROUP_MAP,
    [hasFloorGroups, projectGroups]
  )
  const rootFloorHeaderCountByOccurrenceKey = useMemo(
    () => getRootFloorHeaderCountByOccurrenceKey(rootFloorHeaderKeys),
    [rootFloorHeaderKeys]
  )
  // Why: an id shared by two hosts has no single owner, so leave it unrouted rather than guess.
  const floorGroupOwnerHostIdByGroupId = useMemo(() => {
    if (!hasFloorGroups) {
      return EMPTY_OWNER_HOST_MAP
    }
    const byGroupId = new Map<string, ExecutionHostId | null>()
    for (const group of projectGroups) {
      const hostId = getRepoExecutionHostId(group)
      const existing = byGroupId.get(group.id)
      byGroupId.set(group.id, existing === undefined || existing === hostId ? hostId : null)
    }
    return byGroupId
  }, [hasFloorGroups, projectGroups])

  const commitRepoReorder = useCallback(
    (orderedIds: string[]) => {
      onScrollIntent()
      reorderRepos(orderedIds)
    },
    [reorderRepos, onScrollIntent]
  )
  const { orderedHostIds, nonHostRows } = useMemo(() => {
    const hosts: ExecutionHostId[] = []
    const nonHosts: Row[] = []
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i]
      if (row.type === 'host-header') {
        hosts.push(row.hostId)
      } else {
        nonHosts.push(row)
      }
    }
    return { orderedHostIds: hosts, nonHostRows: nonHosts }
  }, [rows])
  const hostDrag = useHostHeaderDrag({
    orderedHostIds,
    onCommit: onReorderHostSections,
    getScrollContainer: () => scrollRef.current
  })
  useEffect(() => {
    onHostDragActiveChange(hostDrag.state.draggingHostId !== null)
  }, [hostDrag.state.draggingHostId, onHostDragActiveChange])
  useEffect(() => () => onHostDragActiveChange(false), [onHostDragActiveChange])

  const sidebarRepoHeaderIdsByBucket = useMemo(
    () => getSidebarOrderedRepoHeaderIdsByBucket(nonHostRows),
    [nonHostRows]
  )
  const sidebarFloorGroupHeaderIdsByBucket = useMemo(
    () =>
      hasFloorGroups
        ? getSidebarOrderedFloorGroupHeaderIdsByBucket(nonHostRows, floorGroupByIdForHeaderDrag)
        : EMPTY_BUCKET_MAP,
    [hasFloorGroups, nonHostRows, floorGroupByIdForHeaderDrag]
  )
  const repoHeaderIndexByRepoId = useMemo(
    () => indexById(sidebarRepoHeaderIdsByBucket),
    [sidebarRepoHeaderIdsByBucket]
  )
  const repoHeaderBucketByRepoId = useMemo(
    () => bucketById(sidebarRepoHeaderIdsByBucket),
    [sidebarRepoHeaderIdsByBucket]
  )
  const floorGroupHeaderIndexByGroupId = useMemo(
    () => indexById(sidebarFloorGroupHeaderIdsByBucket),
    [sidebarFloorGroupHeaderIdsByBucket]
  )
  const floorGroupHeaderBucketByGroupId = useMemo(
    () => bucketById(sidebarFloorGroupHeaderIdsByBucket),
    [sidebarFloorGroupHeaderIdsByBucket]
  )
  const commitFloorGroupOrder = useCallback(
    (floor: Repo, floorGroupId: string | null, order: number) => {
      void moveProjectToGroup(floor, floorGroupId, order)
    },
    [moveProjectToGroup]
  )
  const commitFloorGroupHeaderOrder = useCallback(
    (groupId: string, tabOrder: number) => {
      if (!Number.isFinite(tabOrder)) {
        return
      }
      onScrollIntent()
      // Why: manual order persists on the group's own host; the focused host may not hold this row.
      const ownerHostId = floorGroupOwnerHostIdByGroupId.get(groupId)
      void updateProjectGroup(groupId, { tabOrder }, { hostId: ownerHostId ?? undefined })
    },
    [floorGroupOwnerHostIdByGroupId, onScrollIntent, updateProjectGroup]
  )
  const commitRootFloorOrder = useCallback(
    (visibleKeys: readonly string[], draggedKey: string, dropIndex: number) => {
      const save = () =>
        enqueueRootFloorOrderForSidebarDrop({
          getState: useAppStore.getState,
          visibleKeys,
          draggedKey,
          dropIndex,
          onCommit: onScrollIntent
        })
      void save()
        .catch(() => false)
        .then((saved) => {
          if (!saved) {
            toast.error(
              translate(
                'auto.components.sidebar.projectOrderSaveFailed',
                'Could not save the complete floor order'
              )
            )
          }
        })
    },
    [onScrollIntent]
  )
  // Drag applies only in manual order; still construct the controller inert for stable hook order.
  const repoDrag = useRepoHeaderDrag({
    orderedRepoIds: allRepoIds,
    sidebarRepoHeaderIdsByBucket,
    repoById: repoMap,
    getLiveRepos: readLiveRepos,
    usesFloorGroupOrdering: hasFloorGroups,
    onCommitRepoOrder: commitRepoReorder,
    onCommitFloorGroupOrder: commitFloorGroupOrder,
    rootProjectHeaderKeys: rootFloorHeaderKeys,
    onCommitRootProjectOrder: commitRootFloorOrder,
    getScrollContainer: () => scrollRef.current
  })
  const floorGroupDrag = useFloorGroupHeaderDrag({
    sidebarProjectGroupHeaderIdsByBucket: sidebarFloorGroupHeaderIdsByBucket,
    floorGroupById: floorGroupByIdForHeaderDrag,
    onCommitFloorGroupTabOrder: commitFloorGroupHeaderOrder,
    rootProjectHeaderKeys: rootFloorHeaderKeys,
    onCommitRootProjectOrder: commitRootFloorOrder,
    getScrollContainer: () => scrollRef.current
  })
  const repoHeaderSectionEndByRepoId = useMemo(
    () =>
      getRepoHeaderSectionEndByRepoId({
        rows: renderRows,
        firstHeaderIndex
      }),
    [firstHeaderIndex, renderRows]
  )
  const floorGroupHeaderSectionEndByGroupId = useMemo(
    () =>
      getFloorGroupHeaderSectionEndByGroupId({
        rows: renderRows,
        firstHeaderIndex
      }),
    [firstHeaderIndex, renderRows]
  )

  const rootFloorHeaderSectionEndByKey = useMemo(
    () =>
      hasFloorGroups
        ? getRootFloorHeaderSectionEndByKey(renderRows, firstHeaderIndex)
        : EMPTY_INDEX_MAP,
    [hasFloorGroups, renderRows, firstHeaderIndex]
  )

  return {
    rootProjectHeaderCountByOccurrenceKey: rootFloorHeaderCountByOccurrenceKey,
    rootProjectHeaderSectionEndByKey: rootFloorHeaderSectionEndByKey,
    canReorderRepoHeaders,
    canReorderProjectGroupHeaders: canReorderFloorGroupHeaders,
    rootProjectHeaderKeys: rootFloorHeaderKeys,
    orderedHostIds,
    hostDrag,
    repoDrag,
    projectGroupDrag: floorGroupDrag,
    sidebarRepoHeaderIdsByBucket,
    sidebarProjectGroupHeaderIdsByBucket: sidebarFloorGroupHeaderIdsByBucket,
    repoHeaderIndexByRepoId,
    repoHeaderBucketByRepoId,
    projectGroupHeaderIndexByGroupId: floorGroupHeaderIndexByGroupId,
    projectGroupHeaderBucketByGroupId: floorGroupHeaderBucketByGroupId,
    repoHeaderSectionEndByRepoId,
    projectGroupHeaderSectionEndByGroupId: floorGroupHeaderSectionEndByGroupId
  }
}
