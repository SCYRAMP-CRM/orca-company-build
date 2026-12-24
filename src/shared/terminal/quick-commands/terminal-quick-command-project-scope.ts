import type { ExecutionHostId } from '../../execution-host/execution-host'
import type { FloorHostSetup } from '../../project/project-types'
import { getTerminalQuickCommandScope } from './terminal-quick-commands'
import type { TerminalQuickCommand } from './terminal-quick-command-types'

export type TerminalQuickCommandFloorSetup = Pick<FloorHostSetup, 'hostId' | 'projectId' | 'repoId'>

type TerminalQuickCommandFloorContext = {
  commandHostId: ExecutionHostId
  projectHostSetups: readonly TerminalQuickCommandFloorSetup[]
  targetHostId: ExecutionHostId
  targetRepoId: string | null
}

type FloorResolution =
  | { kind: 'resolved'; projectId: string }
  | { kind: 'ambiguous' }
  | { kind: 'unknown' }

function resolveFloor(
  setups: TerminalQuickCommandFloorContext['projectHostSetups'],
  hostId: ExecutionHostId,
  repoId: string,
  allowAnyHostFallback: boolean
): FloorResolution {
  const hostMatches = setups.filter((setup) => setup.hostId === hostId && setup.repoId === repoId)
  // Why: commands belong to a settings host, while its repo can execute through that host's SSH.
  const candidates =
    hostMatches.length > 0 || !allowAnyHostFallback
      ? hostMatches
      : setups.filter((s) => s.repoId === repoId)
  const floorIds = new Set(candidates.map((setup) => setup.projectId))
  if (floorIds.size === 0) {
    return { kind: 'unknown' }
  }
  if (floorIds.size > 1) {
    return { kind: 'ambiguous' }
  }
  return { kind: 'resolved', projectId: [...floorIds][0] }
}

export function terminalQuickCommandMatchesWorkspaceFloor(
  command: TerminalQuickCommand,
  context: TerminalQuickCommandFloorContext
): boolean {
  const scope = getTerminalQuickCommandScope(command)
  if (scope.type === 'global') {
    return true
  }
  if (context.targetRepoId === null) {
    return false
  }
  if (context.commandHostId === context.targetHostId && scope.repoId === context.targetRepoId) {
    return true
  }

  const commandFloor = resolveFloor(
    context.projectHostSetups,
    context.commandHostId,
    scope.repoId,
    true
  )
  const targetFloor = resolveFloor(
    context.projectHostSetups,
    context.targetHostId,
    context.targetRepoId,
    false
  )
  if (commandFloor.kind === 'ambiguous' || targetFloor.kind === 'ambiguous') {
    return false
  }
  if (commandFloor.kind === 'resolved' && targetFloor.kind === 'resolved') {
    return commandFloor.projectId === targetFloor.projectId
  }
  return scope.repoId === context.targetRepoId
}

/** Preserve the public names consumed by existing mobile builds. */
export {
  type TerminalQuickCommandFloorSetup as TerminalQuickCommandProjectSetup,
  terminalQuickCommandMatchesWorkspaceFloor as terminalQuickCommandMatchesWorkspaceProject
}
