import type { FloorRuntimeResolutionStore } from '../../../workspaces/execution-host/local-project-runtime-resolution'
import type { RuntimeStore } from '../../../runtime/construction/runtime-store-contract'

export type RegisteredWorktreeRootStore = Pick<RuntimeStore, 'getRepos'> &
  Partial<Pick<RuntimeStore, 'getAllWorktreeMeta'>> &
  Pick<FloorRuntimeResolutionStore, 'getProjects' | 'getSettings'>
