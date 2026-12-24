import {
  getRepoExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import {
  annotateManagedOrcadExecutionHosts,
  indexExecutionHostsById,
  type ManagedOrcadEnvironmentSummary
} from '../../../../../../shared/execution-host/managed-orcad-execution-host'
import {
  buildProjectGroupingIndex,
  getProjectGroupingForRepo,
  type ProjectGroupingModel
} from '../../../../../../shared/sidebar-list/sections/project-section-grouping'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'
import { getHostContextLabel } from '../../../../../../shared/worktree/row-display/host-context-labels'
import type { ExecutionHostRegistryEntry } from '../../../../../../shared/execution-host/execution-host-registry-entry'
import type { SshConnectionState } from '../../../../../../shared/remote-runtime/ssh/ssh-types'

export type FloorHeaderHostContext = {
  hostId: ExecutionHostId
  label: string
  detail: string
}

export function getFloorHeaderHostContexts(args: {
  rows: readonly HostSectionRow[]
  visibleFloorRepoIdsBySection?: ReadonlyMap<string, ReadonlySet<string>>
  hosts: readonly ExecutionHostRegistryEntry[]
  runtimeEnvironments?: readonly ManagedOrcadEnvironmentSummary[]
  sshConnectionStates?: ReadonlyMap<string, Pick<SshConnectionState, 'managedServer'>>
  repoMap: Map<string, Repo>
  projectGrouping?: ProjectGroupingModel
}): ReadonlyMap<string, FloorHeaderHostContext> {
  const hostRegistry = new Map(args.hosts.map((host) => [host.id, host]))
  annotateManagedOrcadExecutionHosts({
    hosts: hostRegistry,
    // Preserve authoritative aliases; feed options need owner configuration to fill them in.
    runtimeEnvironments: (args.runtimeEnvironments ?? []).filter((environment) => {
      const host = hostRegistry.get(toRuntimeExecutionHostId(environment.id))
      return !host?.mergedIntoHostId && !host?.aliasHostIds?.length
    }),
    sshConnectionStates: args.sshConnectionStates
  })
  const hostsById = indexExecutionHostsById([...hostRegistry.values()])
  const canonicalHostId = (hostId: ExecutionHostId): ExecutionHostId =>
    hostsById.get(hostId)?.id ?? hostId
  const floorIndex = buildProjectGroupingIndex(args.projectGrouping)
  const repoHostId = (repo: Repo): ExecutionHostId =>
    canonicalHostId(floorIndex?.setupByRepoId.get(repo.id)?.hostId ?? getRepoExecutionHostId(repo))
  const hostsByFloorKey = new Map<string, Set<ExecutionHostId>>()
  for (const repo of args.repoMap.values()) {
    const key = getProjectGroupingForRepo(repo.id, args.repoMap, floorIndex).key
    const hostId = repoHostId(repo)
    const floorHosts = hostsByFloorKey.get(key) ?? new Set<ExecutionHostId>()
    floorHosts.add(hostId)
    hostsByFloorKey.set(key, floorHosts)
  }
  const candidates = new Map<string, FloorHeaderHostContext>()
  const sectionLabels = new Map<string, string>()
  const hostsByLabel = new Map<string, Set<ExecutionHostId>>()
  for (const row of args.rows) {
    if (row.type === 'host-header') {
      break
    }
    if (row.type !== 'header' || row.icon.kind !== 'project') {
      continue
    }
    const label = row.label
    if (!label) {
      continue
    }
    sectionLabels.set(row.key, label)
    const labelHosts = hostsByLabel.get(label) ?? new Set<ExecutionHostId>()
    hostsByLabel.set(label, labelHosts)
    let ownerHostId: ExecutionHostId
    if (row.repo) {
      const floorHosts = hostsByFloorKey.get(row.key)
      // Row hosts also catch a repo id registered on two machines, which repoMap holds only once;
      // aliases of one machine (SSH and runtime ids) still count once.
      const rowHosts = row.hostRepos
        ? new Set([...row.hostRepos.keys()].map(canonicalHostId))
        : undefined
      if ((rowHosts?.size ?? 0) > 1 || (floorHosts?.size ?? 0) > 1) {
        const visibleRepoIds = args.visibleFloorRepoIdsBySection?.get(row.key)
        const visibleFloorHosts = rowHosts
          ? rowHosts
          : visibleRepoIds
            ? [...visibleRepoIds].flatMap((repoId) => {
                const repo = args.repoMap.get(repoId)
                return repo ? [repoHostId(repo)] : []
              })
            : (floorHosts ?? [])
        for (const hostId of visibleFloorHosts) {
          labelHosts.add(hostId)
        }
        continue
      }
      // A host copy names its own host; repoMap's registration may be another host's twin.
      ownerHostId =
        row.hostId ??
        rowHosts?.values().next().value ??
        floorHosts?.values().next().value ??
        getRepoExecutionHostId(row.repo)
    } else if (
      row.projectGroup &&
      'createdFrom' in row.projectGroup &&
      row.projectGroup.createdFrom === 'folder-scan' &&
      row.projectGroup.parentPath
    ) {
      ownerHostId = getRepoExecutionHostId(row.projectGroup)
    } else {
      continue
    }
    const hostId = canonicalHostId(ownerHostId)
    labelHosts.add(hostId)
    const host = hostsById.get(hostId)
    candidates.set(row.key, {
      hostId,
      label: host?.label ?? getHostContextLabel(hostId),
      detail: host?.detail ?? getHostContextLabel(hostId)
    })
  }
  // Only colliding names across machines need a host label.
  return new Map(
    [...candidates].filter(([key]) => (hostsByLabel.get(sectionLabels.get(key)!)?.size ?? 0) > 1)
  )
}
