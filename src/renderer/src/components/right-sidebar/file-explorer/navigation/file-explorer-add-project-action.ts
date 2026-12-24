import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'
import {
  getRepoExecutionHostId,
  parseExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { TreeNode } from '../tree/file-explorer-types'

export type AddFloorFromFolderModalData = {
  folderPath: string
  runtimeEnvironmentId: string | null
}

// Only paired servers can add projects on SSH hosts; direct ssh: folders cannot.
export function canShowAddAsFloorAction(node: TreeNode, activeRepo: Repo | null): boolean {
  if (!node.isDirectory || !activeRepo || !isFolderRepo(activeRepo)) {
    return false
  }
  return parseExecutionHostId(getRepoExecutionHostId(activeRepo))?.kind !== 'ssh'
}

export function buildAddFloorFromFolderModalData(
  node: TreeNode,
  activeRepo: Repo
): AddFloorFromFolderModalData {
  // Keep subfolders on their repo's owner host rather than the mutable global selection.
  const host = parseExecutionHostId(getRepoExecutionHostId(activeRepo))
  return {
    folderPath: node.path,
    runtimeEnvironmentId: host?.kind === 'runtime' ? host.environmentId : null
  }
}
