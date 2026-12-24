import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import type { Floor } from '../../../shared/project/project-types'
import type { Repo } from '../../../shared/repository/repo-types'
import type { FloorExecutionRuntimeResolution } from '../../../shared/execution-host/project-execution-runtime'
import type { WslDistrosInUse } from '../preflight/wsl-renderer-reask-deferrals'
import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import {
  getRepoExecutionHostId,
  getRepoRoutingConnectionId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../shared/execution-host/execution-host'
import { resolveLocalFloorRuntime } from '../../workspaces/execution-host/local-folder-runtime'
import { getWorktreeMirrorDistroForRuntime } from '../../workspaces/execution-host/project-runtime-git-options'

function projectRuntimeDistro(
  resolution: FloorExecutionRuntimeResolution
): string | null | undefined {
  // A project awaiting repair still means to run there: keep its wait rather than guess.
  return resolution.status === 'repair-required'
    ? resolution.repair.preferredRuntime.distro
    : getWorktreeMirrorDistroForRuntime(resolution)
}

function addFloorRuntimeDistros(store: RuntimeStore, repos: Repo[], add: (d: unknown) => void) {
  if (typeof store.getProjects !== 'function' || typeof store.getSettings !== 'function') {
    return
  }
  // One catalog copy and one settings read per pass, not one per repo (STA-25106).
  const settings = store.getSettings()
  const floorByRepoId = new Map<string, Floor>()
  for (const floor of store.getProjects()) {
    for (const repoId of floor.sourceRepoIds) {
      if (!floorByRepoId.has(repoId)) {
        floorByRepoId.set(repoId, floor)
      }
    }
  }
  const distroByFloorId = new Map<string, string | null | undefined>()
  for (const repo of repos) {
    const floor = floorByRepoId.get(repo.id)
    if (!floor || getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID) {
      continue
    }
    if (!distroByFloorId.has(floor.id)) {
      try {
        distroByFloorId.set(
          floor.id,
          projectRuntimeDistro(resolveLocalFloorRuntime({ getSettings: () => settings }, floor))
        )
      } catch (error) {
        // One unresolvable project must not cost every other wait its prune.
        console.warn('[wsl] Could not resolve a project runtime while pruning re-asks:', error)
        distroByFloorId.set(floor.id, undefined)
      }
    }
    add(distroByFloorId.get(floor.id))
  }
}

/** Every distro a local project or folder workspace still uses, built in one pass over the catalog. */
export function readWslDistrosUsedByFloors(store: RuntimeStore): ReadonlySet<string> | null {
  if (typeof store.getRepos !== 'function') {
    return null
  }
  const used = new Set<string>()
  const add = (distro: unknown): void => {
    if (typeof distro === 'string' && distro.trim()) {
      used.add(distro.trim().toLowerCase())
    }
  }
  const repos = store.getRepos().filter((repo) => !getRepoRoutingConnectionId(repo))
  for (const repo of repos) {
    add(parseWslUncPath(repo.path)?.distro)
  }
  addFloorRuntimeDistros(store, repos, add)
  // A folder workspace (no repo) under \\wsl.localhost\<distro> is just as much a reader.
  for (const folder of store.getFolderWorkspaces?.() ?? []) {
    if (!folder.connectionId) {
      add(parseWslUncPath(folder.folderPath)?.distro)
    }
  }
  return used
}

const inUseByStore = new WeakMap<RuntimeStore, WslDistrosInUse>()

/** One reader per store, so a prune pass builds one index however many re-asks wait on it. */
export function wslDistrosInUseBy(store: RuntimeStore): WslDistrosInUse {
  let read = inUseByStore.get(store)
  if (!read) {
    read = () => readWslDistrosUsedByFloors(store)
    inUseByStore.set(store, read)
  }
  return read
}
