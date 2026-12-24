import { homedir } from 'node:os'
import { createInitialFolderWorkspaceState } from '../../../../shared/folder-workspaces/initial-folder-workspace-state'
import type { PersistedState } from '../../../../shared/orca-profiles/persisted-state-types'
import { createLocalFloorRecord } from '../../../workspaces/catalog/local-project-record'

export function createInitialHomeWorkspaceState(state: PersistedState): PersistedState {
  const home = createLocalFloorRecord({ path: homedir(), kind: 'folder', displayName: '~' })
  return createInitialFolderWorkspaceState(state, home)
}
