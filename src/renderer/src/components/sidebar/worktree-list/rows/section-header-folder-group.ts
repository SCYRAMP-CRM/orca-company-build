import type { GroupHeaderRow } from '../../../../../../shared/sidebar-list/row-types'
import type { FloorGroup } from '../../../../../../shared/project/groups/project-group-types'
import type { FolderWorkspacePathStatus } from '../../../../../../shared/folder-workspaces/folder-workspace-path-status'
import type { SectionHeaderRowContext } from './section-header-row-context'

/** A project-group header backed by a folder on disk; null for repos and plain groups. */
export function folderBackedFloorGroupOf(
  row: GroupHeaderRow,
  isFloorGroupHeader: boolean
): FloorGroup | null {
  return isFloorGroupHeader &&
    !row.repo &&
    row.projectGroup &&
    'parentPath' in row.projectGroup &&
    row.projectGroup.parentPath
    ? row.projectGroup
    : null
}

/** The cached path status of that group's folder. */
export function folderBackedFloorGroupPathStatus(
  ctx: Pick<SectionHeaderRowContext, 'getCachedFolderWorkspacePathStatus'>,
  group: FloorGroup | null
): FolderWorkspacePathStatus | null {
  return group
    ? ctx.getCachedFolderWorkspacePathStatus({ scope: 'project-group', projectGroupId: group.id })
    : null
}
