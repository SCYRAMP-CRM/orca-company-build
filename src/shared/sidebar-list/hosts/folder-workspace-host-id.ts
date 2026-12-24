import type { ExecutionHostId } from '../../execution-host/execution-host'
import type { FolderWorkspace } from '../../folder-workspaces/folder-workspace-types'
import type { FloorGroup } from '../../project/groups/project-group-types'
import { getFolderWorkspaceExecutionHostIdForRows } from './host-filtering'

/** Host headers, filtering and reveal must agree on the folder's execution owner. */
export function getFolderWorkspaceHostId(
  folderWorkspace: Pick<FolderWorkspace, 'connectionId' | 'executionHostId'>,
  floorGroup: Pick<FloorGroup, 'connectionId' | 'executionHostId'>,
  defaultHostId: ExecutionHostId
): ExecutionHostId {
  return getFolderWorkspaceExecutionHostIdForRows({
    folderWorkspace,
    projectGroup: floorGroup,
    defaultHostId
  })
}
