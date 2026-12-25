import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { getFloorGroupingSettings } from '../../../../../../shared/project/grouping/project-grouping-settings'
import React, { useCallback, useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { filterFloorRows } from '../../directory/filter-lists'
import { useChatListView } from '../../other-computers/chat-list-view-store'
import { createPortal } from 'react-dom'
import { useAppStore } from '@/store'
import { selectSidebarChildrenByParentIdentity } from '@/store/slices/worktrees/metadata/cross-store-lineage-parents'
import { useShallow } from 'zustand/react/shallow'
import {
  useAllWorktrees,
  useWorktreeMap
} from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { useProjectHostSetupProjection } from '@/store/projects/use-project-host-setup-projection'
import { useRepoMap } from '@/store/repos/use-repository-catalog'
import { useSidebarFloorActions } from './use-sidebar-floor-actions'
import { openHeaderCreateComposer } from '../rows/header-create-workspace-target'
import { getSettingsFocusedExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { getActiveSidebarWorkspaceId } from '../../../../../../shared/workspace/identity/workspace-scope'
import { getPinnedWorktreeDisplayPolicy } from '../../../../../../shared/sidebar-list/row-types'
import {
  getFloorGroupHeaderKey,
  isFloorSectionGroupKey
} from '../../../../../../shared/sidebar-list/sections/group-keys'
import { selectWorktreeListReviewCacheInputs } from './review-cache-inputs'
import type { VirtualizedScrollAnchor } from '@/lib/list-interaction/virtualized-scrolling/useVirtualizedScrollAnchor'
import { SidebarWorktreeListDialogs } from '../rows/ProjectGroupDialogs'
import { SidebarWorktreeListEmptyState } from './EmptyState'
import { VirtualizedWorktreeViewport } from '../viewport/VirtualizedWorktreeViewport'
import { markSidebarWorktreeActiveImmediately } from '../rows/option-dom'
import { EMPTY_PROJECT_GROUPS } from '../viewport/viewport-props'
import { NOOP_WORKSPACE_BOARD_DRAG_PREVIEW_CALLBACK } from '../drag/drop-commit-context'
import { useAgentSendTargetWorktreeId } from './use-agent-send-target'
import { useFloorGroupDialogs } from '../rows/use-project-group-dialogs'
import { useSidebarRevealRequests } from '../navigation/use-reveal-requests'
import { useSidebarWorktreeFilters } from './use-filters'
import { useSidebarWorktreeSelection } from '../navigation/use-selection'
import { useWindowSidebarListModel } from './use-window-list-model'
import { useMainSidebarListModel } from './use-main-list-model'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { ORCA_SIDEBAR_INPUTS_IS_MAIN } from '../../../../../../shared/sidebar-list/feed/sidebar-inputs-switch'
import { useWorktreeStatusMutations } from '../drag/use-status-mutations'
import { shouldFiltersHideAllRows } from './sidebar-empty-state-gate'
import { useWorkspaceBoardStatuses } from '../../workspace-status/presentation/use-workspace-board-statuses'
import { FloorsCollapseAllButton } from '../controls/ProjectsCollapseAllButton'
import { useFloorsCollapseShortcut } from '../controls/use-projects-collapse-shortcut'
import { useFloorsCollapseAllAnnouncement } from '../controls/use-projects-collapse-all-announcement'
import { useRowsWithRemoteChats } from '../../other-computers/use-remote-chat-rows'
import { useRowsWithFloorChats } from '../../floor-chats/use-rows-with-floor-chats'
import {
  areAllFloorsCollapsed,
  getRenderedFloorCollapseKeys,
  setAllFloorsCollapsed
} from './project-collapse-all'
import {
  selectDetectedWorktreesByRepo,
  selectFolderWorkspaces
} from '@/store/workspaces/catalog/workspace-record-fields'

type WorktreeListProps = {
  directoryTerm?: string
  listActive?: boolean
  scrollOffsetRef: React.MutableRefObject<number>
  scrollAnchorRef: React.MutableRefObject<VirtualizedScrollAnchor>
  workspaceBoardOpen?: boolean
  onWorktreeCardClick?: () => void
  onWorkspaceBoardDragPreviewStart?: () => void
  onWorkspaceBoardDragPreviewCommit?: () => void
  onWorkspaceBoardDragPreviewCancel?: () => void
  projectsCollapseTarget?: HTMLElement | null
}

const getAppStoreState = (): ReturnType<typeof useAppStore.getState> => useAppStore.getState()

// Desktop windows consume main’s sidebar inputs; paired web clients derive their own view.
const useSidebarListModel =
  ORCA_SIDEBAR_INPUTS_IS_MAIN && !isPairedWebClientWindow()
    ? useMainSidebarListModel
    : useWindowSidebarListModel

const WorktreeList = React.memo(function WorktreeList({
  directoryTerm = '',
  listActive = true,
  scrollOffsetRef,
  scrollAnchorRef,
  workspaceBoardOpen = false,
  onWorktreeCardClick,
  onWorkspaceBoardDragPreviewStart = NOOP_WORKSPACE_BOARD_DRAG_PREVIEW_CALLBACK,
  onWorkspaceBoardDragPreviewCommit = NOOP_WORKSPACE_BOARD_DRAG_PREVIEW_CALLBACK,
  onWorkspaceBoardDragPreviewCancel = NOOP_WORKSPACE_BOARD_DRAG_PREVIEW_CALLBACK,
  projectsCollapseTarget
}: WorktreeListProps) {
  const t = useTranslate()
  const chatListView = useChatListView()
  const allWorktrees = useAllWorktrees()
  const repoMap = useRepoMap()
  const worktreeMap = useWorktreeMap()
  const repos = useAppStore((s) => s.repos)
  const worktreeLineageById = useAppStore((s) => s.worktreeLineageById)
  const childrenByParentIdentity = useAppStoreWithHostStatuses(
    selectSidebarChildrenByParentIdentity
  )
  const detectedWorktreesByRepo = useAppStore((s) => selectDetectedWorktreesByRepo(s))
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const activeWorkspaceExecutionHostId = useAppStore((s) => s.activeWorkspaceExecutionHostId)
  const activeWorkspaceKey = useAppStore((s) => s.activeWorkspaceKey)
  const currentSidebarWorktreeId = useMemo(
    () => getActiveSidebarWorkspaceId(activeWorkspaceKey, activeWorktreeId),
    [activeWorkspaceKey, activeWorktreeId]
  )
  const groupBy = useAppStore((s) => s.groupBy)
  const boardStatuses = useWorkspaceBoardStatuses()
  const sortBy = useAppStore((s) => s.sortBy)
  const floorOrderBy = useAppStore((s) => s.projectOrderBy)
  const {
    openModal,
    openSettingsPage,
    openSettingsTarget,
    clearPendingRevealWorktreeId,
    clearPendingRevealSidebarRow,
    toggleCollapsedGroup: toggleGroup,
    setCollapsedGroups
  } = getAppStoreState()
  const activeView = useAppStore((s) => s.activeView)
  const activeModal = useAppStore((s) => s.activeModal)
  const pendingRevealWorktree = useAppStore((s) => s.pendingRevealWorktree)
  const pendingRevealSidebarRow = useAppStore((s) => s.pendingRevealSidebarRow)
  const collapsedGroups = useAppStore((s) => s.collapsedGroups)
  const floorGroups = useAppStore((s) => s.projectGroups ?? EMPTY_PROJECT_GROUPS)
  const folderWorkspaces = useAppStore((s) => selectFolderWorkspaces(s))
  const settings = useAppStore((s) => s.settings)
  const cardProps = useAppStore((s) => s.worktreeCardProperties)
  const { prCache, hostedReviewCache } = useAppStore(
    useShallow((s) => selectWorktreeListReviewCacheInputs(s, groupBy, cardProps))
  )
  const pinnedDisplayPolicy = getPinnedWorktreeDisplayPolicy(settings)
  const defaultHostId = getSettingsFocusedExecutionHostId(settings)
  const projectHostSetupProjection = useProjectHostSetupProjection()
  const groupingSettings = getFloorGroupingSettings(settings)
  const floorGrouping = useMemo(
    () => ({
      projects: projectHostSetupProjection.projects,
      projectHostSetups: projectHostSetupProjection.setups,
      groupingSettings
    }),
    [projectHostSetupProjection, groupingSettings]
  )

  const agentSendTargetWorktreeId = useAgentSendTargetWorktreeId()
  const { filterState, hasFilters, clearFilters, revealWorkspaceFilters } =
    useSidebarWorktreeFilters()
  const { visibleWorktrees, visibleScope, externalWorktreeCards, rowModel } = useSidebarListModel({
    filterState,
    sortBy,
    groupBy,
    projectOrderBy: floorOrderBy,
    pinnedDisplayPolicy,
    defaultHostId,
    workspaceStatuses: boardStatuses,
    settings,
    collapsedGroups,
    repos,
    repoMap,
    allWorktrees,
    worktreeMap,
    worktreeLineageById,
    projectGroups: floorGroups,
    folderWorkspaces,
    projectGrouping: floorGrouping,
    detectedWorktreesByRepo,
    prCache,
    agentSendTargetWorktreeId
  })
  const visibleFloorRepoIdsBySection = useMemo(
    () => new Map(rowModel.occurrencePlan.sections.map(({ key, group }) => [key, group.repoIds])),
    [rowModel.occurrencePlan]
  )
  const effectiveCollapsedGroups = rowModel.effectiveCollapsedGroups
  // Web only: the other computers' chats, inside the projects of the same name.
  const combined = useRowsWithRemoteChats(rowModel.sectionRows, groupBy, effectiveCollapsedGroups)
  const withFloorChats = useRowsWithFloorChats(combined, groupBy, effectiveCollapsedGroups)
  const listRows = useMemo(
    () => filterFloorRows(withFloorChats, directoryTerm),
    [withFloorChats, directoryTerm]
  )
  const floorCollapseKeys = useMemo(
    () => (groupBy === 'repo' ? getRenderedFloorCollapseKeys(listRows) : []),
    [groupBy, listRows]
  )
  const floorSectionCount = useMemo(
    () =>
      new Set([
        ...rowModel.occurrencePlan.sections.map(({ key }) => key).filter(isFloorSectionGroupKey),
        ...visibleScope.visibleProjectGroupsForRows.map(({ id }) => getFloorGroupHeaderKey(id))
      ]).size,
    [rowModel.occurrencePlan, visibleScope.visibleProjectGroupsForRows]
  )
  const allFloorsCollapsed = areAllFloorsCollapsed(floorCollapseKeys, effectiveCollapsedGroups)
  const handleToggleAllFloors = useCallback(() => {
    void useAppStore.getState().recordFeatureInteraction('projects-collapse-all')
    // Direction follows what is displayed, which may differ from stored state while a picker forces sections open.
    setCollapsedGroups(
      setAllFloorsCollapsed(
        useAppStore.getState().collapsedGroups,
        floorCollapseKeys,
        !allFloorsCollapsed
      )
    )
  }, [allFloorsCollapsed, floorCollapseKeys, setCollapsedGroups])
  // Full-page Tasks/Activity views have no selected worktree card.
  const activeCardWorktreeId =
    activeView === 'tasks' || activeView === 'activity' ? null : currentSidebarWorktreeId
  const selection = useSidebarWorktreeSelection({
    sectionRows: listRows,
    shown: listActive,
    pinnedDisplayPolicy,
    active: { worktreeId: activeCardWorktreeId, hostId: activeWorkspaceExecutionHostId }
  })
  const statusMutations = useWorktreeStatusMutations({
    workspaceStatuses: boardStatuses,
    sortBy
  })
  const floorGroupDialogs = useFloorGroupDialogs({ repos, repoMap, projectGroups: floorGroups })

  const handleImmediateWorktreeActivate = useCallback((worktreeId: string, rowKey?: string) => {
    // Update the active row directly on pointer input to avoid virtualized rerender latency; store state reconciles afterward.
    markSidebarWorktreeActiveImmediately(worktreeId, rowKey)
  }, [])

  const {
    handleOpenRepoSettings,
    handleOpenWorktreeVisibility,
    handleRemoveFloor,
    handleCreateFolderWorkspace
  } = useSidebarFloorActions({ openModal, openSettingsPage, openSettingsTarget })

  useSidebarRevealRequests({
    groupBy,
    sectionRows: rowModel.sectionRows,
    visibleWorktrees,
    visibleFolderWorkspaces: visibleScope.visibleFolderWorkspacesForRows,
    currentSidebarWorktreeId,
    currentSidebarExecutionHostId: activeWorkspaceExecutionHostId,
    worktreeMap,
    worktrees: allWorktrees,
    folderWorkspaces,
    hasFilters,
    revealWorkspaceFilters
  })

  const filtersHideAllRows = shouldFiltersHideAllRows({
    hasFilters,
    visibleWorktreeCount: visibleWorktrees.length,
    visibleFolderWorkspaceCount: visibleScope.visibleFolderWorkspacesForRows.length,
    placeholderRepoCount: rowModel.placeholderRepoIds.size,
    importedWorktreeCardCount: externalWorktreeCards.importedWorktreesByRepo.size
  })
  useFloorsCollapseShortcut(
    listActive && floorCollapseKeys.length > 0 && !filtersHideAllRows,
    handleToggleAllFloors
  )
  const announceFloorCollapse = useFloorsCollapseAllAnnouncement(
    Boolean(projectsCollapseTarget) &&
      groupBy === 'repo' &&
      floorSectionCount > 1 &&
      !filtersHideAllRows
  )
  const handleToggleGroup = useCallback(
    (groupKey: string) => {
      toggleGroup(groupKey)
      announceFloorCollapse(groupKey)
    },
    [announceFloorCollapse, toggleGroup]
  )
  if (directoryTerm && listRows.length === 0 && !filtersHideAllRows) {
    return (
      <div role="status" className="px-4 py-2 text-xs text-muted-foreground">
        {chatListView === 'devices' && isPairedWebClientWindow()
          ? t('sidebar.directory.noneHere', 'No floors match on this computer.')
          : t('sidebar.directory.noFloors', 'No floors match this search.')}
      </div>
    )
  }
  // Clear Filters must outrank empty project headers when filtering hides every workspace.
  // Other computers' rows alone still make a list.
  const onlyHere = combined.length === rowModel.sectionRows.length
  if ((!directoryTerm && rowModel.rows.length === 0 && onlyHere) || filtersHideAllRows) {
    return <SidebarWorktreeListEmptyState hasFilters={hasFilters} onClearFilters={clearFilters} />
  }

  return (
    <>
      {projectsCollapseTarget && floorCollapseKeys.length > 0
        ? createPortal(
            <FloorsCollapseAllButton
              allCollapsed={allFloorsCollapsed}
              onToggle={handleToggleAllFloors}
            />,
            projectsCollapseTarget
          )
        : null}
      <SidebarWorktreeListDialogs
        dialogs={floorGroupDialogs}
        repos={repos}
        settings={settings}
        suppressExternalWorktreeInboxRepoId={
          externalWorktreeCards.suppressExternalWorktreeInboxRepoId
        }
        setSuppressExternalWorktreeInboxRepoId={
          externalWorktreeCards.setSuppressExternalWorktreeInboxRepoId
        }
        newExternalWorktreeInboxActionState={
          externalWorktreeCards.newExternalWorktreeInboxActionState
        }
        onConfirmSuppressExternalWorktreeInbox={() => {
          void externalWorktreeCards.handleConfirmSuppressExternalWorktreeInbox()
        }}
        onOpenWorktreeVisibility={handleOpenWorktreeVisibility}
      />
      <VirtualizedWorktreeViewport
        // Wake moves status headers; preserve viewport identity across those changes.
        key={`group:${groupBy}:host:${filterState.visibleWorkspaceHostIds?.join(',') ?? 'all'}:lineage`}
        rows={listRows}
        hostOptions={rowModel.hostOptions}
        occurrencePlan={rowModel.occurrencePlan}
        visibleProjectRepoIdsBySection={visibleFloorRepoIdsBySection}
        activeWorktreeId={activeCardWorktreeId}
        activeWorkspaceExecutionHostId={activeWorkspaceExecutionHostId}
        currentWorktreeId={currentSidebarWorktreeId}
        groupBy={groupBy}
        pinnedDisplayPolicy={pinnedDisplayPolicy}
        projectOrderBy={floorOrderBy}
        toggleGroup={handleToggleGroup}
        onToggleAllProjects={floorCollapseKeys.length > 0 ? handleToggleAllFloors : undefined}
        collapsedGroups={effectiveCollapsedGroups}
        handleCreateForRepo={openHeaderCreateComposer}
        handleOpenRepoSettings={handleOpenRepoSettings}
        handleOpenWorktreeVisibility={handleOpenWorktreeVisibility}
        handleShowImportedWorktrees={externalWorktreeCards.handleShowImportedWorktrees}
        handleKeepImportedWorktreesHidden={externalWorktreeCards.handleKeepImportedWorktreesHidden}
        importedWorktreeCardActionState={externalWorktreeCards.importedWorktreeCardActionState}
        handleOpenSuppressExternalWorktreeInbox={
          externalWorktreeCards.handleOpenSuppressExternalWorktreeInbox
        }
        newExternalWorktreeInboxActionState={
          externalWorktreeCards.newExternalWorktreeInboxActionState
        }
        handleRemoveProject={handleRemoveFloor}
        handleCreateGroupFromRepo={floorGroupDialogs.handleCreateGroupFromRepo}
        handleMoveProjectToGroup={floorGroupDialogs.handleMoveProjectToGroup}
        handleRemoveProjectFromGroup={floorGroupDialogs.handleRemoveProjectFromGroup}
        handleRenameProjectGroup={floorGroupDialogs.handleRenameProjectGroup}
        handleDeleteProjectGroup={floorGroupDialogs.handleDeleteProjectGroup}
        handleRefreshProjectGroup={floorGroupDialogs.handleRefreshProjectGroup}
        handleCreateFolderWorkspace={handleCreateFolderWorkspace}
        activeModal={activeModal}
        pendingRevealWorktree={pendingRevealWorktree}
        pendingRevealSidebarRow={pendingRevealSidebarRow}
        clearPendingRevealWorktreeId={clearPendingRevealWorktreeId}
        clearPendingRevealSidebarRow={clearPendingRevealSidebarRow}
        agentSendTargetWorktreeId={agentSendTargetWorktreeId}
        worktrees={visibleWorktrees}
        folderWorkspaces={folderWorkspaces}
        selectedWorktreeIds={selection.selectedWorktreeIds}
        selectedWorktrees={selection.selectedWorktrees}
        focusedWorktree={selection.focusedWorktree}
        focusedWorkspaceExecutionHostId={selection.focusedWorkspaceExecutionHostId}
        onKeyboardSelect={selection.selectWorktree}
        onSelectionGesture={selection.updateSelectionForGesture}
        onImmediateWorktreeActivate={handleImmediateWorktreeActivate}
        onContextMenuSelect={selection.selectForContextMenu}
        repoMap={repoMap}
        defaultHostId={defaultHostId}
        worktreeMap={worktreeMap}
        worktreeLineageById={worktreeLineageById}
        childrenByParentIdentity={childrenByParentIdentity}
        allRepoIds={rowModel.allRepoIds}
        onReorderHostSections={rowModel.handleReorderHostSections}
        onHostDragActiveChange={rowModel.setHostDragActive}
        prCache={prCache}
        hostedReviewCache={hostedReviewCache}
        workspaceStatuses={boardStatuses}
        projectGrouping={floorGrouping}
        projectGroups={floorGroups}
        visibleProjectGroups={visibleScope.visibleProjectGroupsForRows}
        onMoveWorktreeToStatus={statusMutations.moveWorktreeToStatus}
        onMoveWorktreesToStatus={statusMutations.moveWorktreesToStatus}
        onMoveWorktreesToStatusAtIndex={statusMutations.moveWorktreesToStatusAtIndex}
        onPinWorktree={statusMutations.pinWorktree}
        onPinWorktrees={statusMutations.pinWorktrees}
        onDropWorktreesOnWorkspaceBoard={statusMutations.dropWorktreesOnWorkspaceBoard}
        workspaceBoardOpen={workspaceBoardOpen}
        onWorktreeCardClick={onWorktreeCardClick}
        onWorkspaceBoardDragPreviewStart={onWorkspaceBoardDragPreviewStart}
        onWorkspaceBoardDragPreviewCommit={onWorkspaceBoardDragPreviewCommit}
        onWorkspaceBoardDragPreviewCancel={onWorkspaceBoardDragPreviewCancel}
        shouldShowWorkspaceBoardDropIndicator={
          statusMutations.shouldShowWorkspaceBoardDropIndicator
        }
        onReorderWorktrees={statusMutations.reorderWorktrees}
        scrollOffsetRef={scrollOffsetRef}
        scrollAnchorRef={scrollAnchorRef}
      />
    </>
  )
})

export default WorktreeList
