import { parseWslPath } from '../wsl/filesystem/unc-path-access'
import { toLinuxPath } from '../../shared/file-access/wsl-paths'
import type { FloorExecutionRuntimeResolution } from '../../shared/execution-host/project-execution-runtime'

export type HookRuntimeTarget = {
  wslDistro?: string | null
}

export function getHookRuntimeTarget(
  floorRuntime?: FloorExecutionRuntimeResolution | HookRuntimeTarget
): HookRuntimeTarget | undefined {
  if (!floorRuntime) {
    return undefined
  }

  if ('status' in floorRuntime) {
    if (floorRuntime.status === 'repair-required') {
      return floorRuntime.repair.preferredRuntime.kind === 'wsl'
        ? { wslDistro: floorRuntime.repair.preferredRuntime.distro }
        : undefined
    }
    return floorRuntime.runtime.kind === 'wsl'
      ? { wslDistro: floorRuntime.runtime.distro }
      : undefined
  }

  return floorRuntime.wslDistro ? { wslDistro: floorRuntime.wslDistro } : undefined
}

export function getHookWslContext(
  cwd: string,
  runtimeTarget?: HookRuntimeTarget
): { distro: string | null; linuxPath: string } | null {
  const pathInfo = parseWslPath(cwd)
  if (pathInfo) {
    return pathInfo
  }

  const wslDistro = runtimeTarget?.wslDistro?.trim()
  if (!wslDistro) {
    return null
  }

  // Project runtime may route a Windows checkout through WSL; hooks need its Linux path.
  return {
    distro: wslDistro,
    linuxPath: toLinuxPath(cwd)
  }
}
