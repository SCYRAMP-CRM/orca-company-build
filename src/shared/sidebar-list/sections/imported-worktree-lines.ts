import type { ExecutionHostId } from '../../execution-host/execution-host'
import { getRepoExecutionHostIdOrDefault } from '../../execution-host/execution-host'
import { getHostContextLabel } from '../../worktree/row-display/host-context-labels'
import type { ImportedWorktreesCardCandidate, Row } from '../row-types'

/**
 * Outside project grouping no header owns a project, so one line at the end of the list covers
 * every project's hidden worktrees. A line per host lets host sections file it under its host.
 */
export function appendImportedWorktreeLines(
  rows: Row[],
  args: {
    importedWorktreesByRepo: ReadonlyMap<string, ImportedWorktreesCardCandidate>
    defaultHostId: ExecutionHostId
    hostLabelById?: ReadonlyMap<string, string>
  }
): Row[] {
  const floorsByHostId = new Map<ExecutionHostId, ImportedWorktreesCardCandidate[]>()
  for (const candidate of args.importedWorktreesByRepo.values()) {
    const hostId = getRepoExecutionHostIdOrDefault(candidate.repo, args.defaultHostId)
    const floors = floorsByHostId.get(hostId)
    if (floors) {
      floors.push(candidate)
    } else {
      floorsByHostId.set(hostId, [candidate])
    }
  }
  const nameHosts = floorsByHostId.size > 1
  for (const [hostId, floors] of floorsByHostId) {
    const hostLabel = nameHosts
      ? getHostContextLabel(hostId, { hostLabelById: args.hostLabelById })
      : undefined
    rows.push({
      type: 'imported-worktrees-card',
      key: `imported-worktrees-card:all-projects:${hostId}`,
      placement: 'all-projects',
      hostId,
      projects: floors,
      ...(hostLabel ? { hostContextLabel: hostLabel, hostContextHostId: hostId } : {})
    })
  }
  return rows
}
