import type React from 'react'
import type { FolderWorkspacePathStatus } from '../../../../../../shared/folder-workspaces/folder-workspace-path-status'
import type { FloorGroup } from '../../../../../../shared/project/groups/project-group-types'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type {
  WorkspaceStatus,
  WorkspaceStatusDefinition
} from '../../../../../../shared/worktree/types'
import type { WorktreeGroupBy } from '../../../../../../shared/sidebar-list/row-types'
import type { WorktreeSidebarHeaderDrag } from '../drag/use-header-drag'
import type { FloorHeaderHostContext } from './project-header-host-context'
import type { RepoHeaderFloorActions } from './repo-header-project-actions'

export type SectionHeaderRowContext = {
  groupBy: WorktreeGroupBy
  floorHeaderHostContexts?: ReadonlyMap<string, FloorHeaderHostContext>
  collapsedGroups: Set<string>
  workspaceStatuses: readonly WorkspaceStatusDefinition[]
  projectGroups: readonly FloorGroup[]
  highlightedRevealRowKey: string | null
  dragOverStatus: WorkspaceStatus | null
  pinDragOver: boolean
  headerDrag: WorktreeSidebarHeaderDrag
  getCachedFolderWorkspacePathStatus: (request: {
    scope: 'project-group'
    projectGroupId: string
  }) => FolderWorkspacePathStatus | null
  toggleGroupWithScrollAnchor: (groupKey: string) => void
  toggleAllProjects?: () => void
  projectActions: RepoHeaderFloorActions
  onRenameFloorGroup: (groupId: string, currentName: string, hostId?: ExecutionHostId) => void
  onDeleteFloorGroup: (groupId: string, groupName: string, hostId?: ExecutionHostId) => void
  onRefreshFloorGroup?: (floorGroup: FloorGroup) => void
  onCreateFolderWorkspace: (floorGroup: FloorGroup) => void
  onWorkspaceStatusDragOver: (event: React.DragEvent, status: WorkspaceStatus) => void
  onWorkspaceStatusDragLeave: (event: React.DragEvent) => void
  onWorkspacePinDragOver: (event: React.DragEvent) => void
  onWorkspacePinDragLeave: (event: React.DragEvent) => void
  onWorkspaceStatusDrop: (event: React.DragEvent, status: WorkspaceStatus) => void
}
