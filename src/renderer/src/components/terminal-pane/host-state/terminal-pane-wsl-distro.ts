import { getLocalFloorExecutionRuntimeContext } from '@/runtime/hosts/preflight/local-preflight-context'
import {
  getCachedWindowsTerminalCapabilities,
  hasCachedWindowsTerminalCapabilities
} from '@/runtime/hosts/capabilities/windows-terminal-capabilities'
import { parseWslUncPath } from '../../../../../shared/file-access/wsl-paths'

type PaneWslDistroState = Parameters<typeof getLocalFloorExecutionRuntimeContext>[0]

/** Match pty-connection’s runtime distro: local WSL panes print POSIX paths even when the worktree is on a Windows drive. */
export function resolvePaneWslDistro(
  state: PaneWslDistroState,
  worktreeId: string,
  worktreePath: string,
  resolvedTarget?: Parameters<typeof getLocalFloorExecutionRuntimeContext>[4]
): string | null {
  const capabilities = hasCachedWindowsTerminalCapabilities()
    ? getCachedWindowsTerminalCapabilities()
    : null
  const floorRuntime = getLocalFloorExecutionRuntimeContext(
    state,
    worktreeId,
    undefined,
    {
      wslAvailable: capabilities?.wslAvailable,
      availableWslDistros: capabilities?.wslDistros ?? null
    },
    resolvedTarget
  )
  if (floorRuntime?.status === 'resolved') {
    return floorRuntime.runtime.kind === 'wsl' ? floorRuntime.runtime.distro : null
  }
  if (floorRuntime?.status === 'repair-required') {
    return floorRuntime.repair.preferredRuntime.distro
  }
  return parseWslUncPath(worktreePath)?.distro ?? null
}
