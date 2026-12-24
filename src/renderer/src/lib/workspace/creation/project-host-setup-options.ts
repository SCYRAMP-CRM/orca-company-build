import {
  getExecutionHostLabel,
  isRuntimeOwnedSshTargetId,
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { ExecutionHostRegistryEntry } from '../../../../../shared/execution-host/execution-host-registry-entry'
import { getHostHealthUnavailableDetail } from './project-host-health-detail'
import { getNeedsSetupDetail } from './project-host-needs-setup-detail'
import { isHostLocalFloorId } from '../../../../../shared/project/host-setup/project-host-setup-projection'
import { isEphemeralVmRuntimeEnvironment } from '../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { isMergedAwayExecutionHost } from '../../../../../shared/execution-host/managed-orcad-execution-host'
import {
  PROJECT_HOST_SETUP_RUNTIME_CAPABILITY,
  WORKSPACE_RUN_CONTEXT_RUNTIME_CAPABILITY
} from '../../../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'
import type { FloorHostSetup } from '../../../../../shared/project/project-types'
import type { Repo, RepoKind } from '../../../../../shared/repository/repo-types'
import { getRepoKind } from '../../../../../shared/repository/repo-kind'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { translateHostDisplayLabel } from '@/runtime/hosts/display/execution-host-label'
import { dedupeReadySetupRows, type SelectedFloorHostSetup } from './project-host-setup-row-dedupe'
import {
  resolveFloorGroupingMode,
  type FloorGroupingSettings
} from '../../../../../shared/project/grouping/project-grouping-settings'

export type FloorHostSetupSelection = { id: string; hostId: ExecutionHostId }

export type FloorHostSetupOption =
  | {
      id: string
      kind: 'ready'
      projectId: string
      hostId: ExecutionHostId
      repoId: string
      label: string
      detail: string
      path: string
      /** Same-checkout setups on this machine's other host id that this row stands for. */
      aliasSetups?: readonly FloorHostSetupSelection[]
    }
  | {
      id: string
      kind: 'needs-setup'
      projectId: string
      hostId: ExecutionHostId
      label: string
      detail: string
      isAvailable: boolean
      // Only connection errors warrant alarm; dormant disconnected hosts are not broken.
      attention: boolean
      // Available pathless hosts can set up in place; connecting/in-progress/unsupported hosts need another step.
      canSetLocation: boolean
      connectAction?: { kind: 'ssh'; targetId: string } | { kind: 'runtime'; environmentId: string }
    }

export type ReadyFloorHostSetupOption = Extract<FloorHostSetupOption, { kind: 'ready' }>

export type NeedsSetupFloorHostOption = Extract<FloorHostSetupOption, { kind: 'needs-setup' }>

export function getFloorHostSetupSelectionKey(
  option: Pick<FloorHostSetupOption, 'id' | 'hostId'>
): string {
  return JSON.stringify([option.id, option.hostId])
}

type BuildReadySetupOptionsInput = {
  projectId: string
  projectHostSetups: readonly FloorHostSetup[]
  eligibleRepos: readonly Repo[]
  hosts: readonly ExecutionHostRegistryEntry[]
  selectedSetup?: SelectedFloorHostSetup | null
  groupingSettings?: FloorGroupingSettings
}

type BuildNeedsSetupOptionsInput = {
  projectId: string
  hostLocalKind: RepoKind | null
  hosts: readonly ExecutionHostRegistryEntry[]
  readySetupByHost: ReadonlyMap<ExecutionHostId, ReadyFloorHostSetupOption>
  pendingSetupByHost: ReadonlyMap<ExecutionHostId, FloorHostSetup>
}

type BuildFloorHostSetupOptionsInput = {
  projectId: string | null
  projectHostSetups: readonly FloorHostSetup[]
  eligibleRepos: readonly Repo[]
  hosts: readonly ExecutionHostRegistryEntry[]
  /** Shown as its host's row when that host has several checkouts of the project. */
  selectedSetup?: SelectedFloorHostSetup | null
  groupingSettings?: FloorGroupingSettings
}

export function buildFloorHostSetupOptions({
  projectId,
  projectHostSetups,
  eligibleRepos,
  hosts,
  selectedSetup,
  groupingSettings
}: BuildFloorHostSetupOptionsInput): FloorHostSetupOption[] {
  if (!projectId) {
    return []
  }
  const readyOptions = buildReadySetupOptions({
    projectId,
    projectHostSetups,
    eligibleRepos,
    hosts,
    selectedSetup,
    groupingSettings
  })
  const readySetupByHost = new Map(readyOptions.map((option) => [option.hostId, option]))
  const pendingSetupByHost = getPendingSetupByHost(projectId, projectHostSetups)
  return [
    ...readyOptions,
    ...buildNeedsSetupOptions({
      projectId,
      hostLocalKind: getHostLocalFloorKind(projectId, projectHostSetups),
      hosts,
      readySetupByHost,
      pendingSetupByHost
    })
  ].sort((a, b) => compareFloorHostSetupOptions(a, b))
}

function getHostLocalFloorKind(
  floorId: string,
  floorHostSetups: readonly FloorHostSetup[]
): RepoKind | null {
  if (!isHostLocalFloorId(floorId)) {
    return null
  }
  const setup = floorHostSetups.find((candidate) => candidate.projectId === floorId)
  return setup ? getRepoKind(setup) : 'git'
}

function getPendingSetupByHost(
  floorId: string,
  floorHostSetups: readonly FloorHostSetup[]
): Map<ExecutionHostId, FloorHostSetup> {
  const setups = new Map<ExecutionHostId, FloorHostSetup>()
  for (const setup of floorHostSetups) {
    if (setup.projectId !== floorId || setup.setupState === 'ready') {
      continue
    }
    if (!setups.has(setup.hostId)) {
      setups.set(setup.hostId, setup)
    }
  }
  return setups
}

function buildReadySetupOptions({
  projectId,
  projectHostSetups,
  eligibleRepos,
  hosts,
  selectedSetup,
  groupingSettings
}: BuildReadySetupOptionsInput): ReadyFloorHostSetupOption[] {
  const eligibleRepoIds = new Set(eligibleRepos.map((repo) => repo.id))
  const hostById = new Map(hosts.map((host) => [host.id, host]))
  const readySetups = projectHostSetups.filter((setup) => {
    const host = hostById.get(setup.hostId)
    return (
      setup.projectId === projectId &&
      setup.setupState === 'ready' &&
      eligibleRepoIds.has(setup.repoId) &&
      Boolean(host) &&
      !isEphemeralVmFloorHost(host) &&
      !isRuntimeOwnedSshSetupHost(setup.hostId)
    )
  })
  const combinedSetupIds = new Set<string>()
  const options = readySetups.map((setup) => {
    if (resolveFloorGroupingMode(setup, groupingSettings) === 'repository') {
      combinedSetupIds.add(setup.id)
    }
    return {
      id: setup.id,
      kind: 'ready' as const,
      projectId: setup.projectId,
      hostId: setup.hostId,
      repoId: setup.repoId,
      label: hostById.get(setup.hostId)
        ? translateHostDisplayLabel(hostById.get(setup.hostId)!)
        : getExecutionHostLabel(setup.hostId),
      detail: setup.displayName,
      path: setup.path
    }
  })
  return dedupeReadySetupRows(options, hostById, selectedSetup, combinedSetupIds)
}

function buildNeedsSetupOptions({
  projectId,
  hostLocalKind,
  hosts,
  readySetupByHost,
  pendingSetupByHost
}: BuildNeedsSetupOptionsInput): NeedsSetupFloorHostOption[] {
  return hosts
    .filter(
      (host) =>
        !readySetupByHost.has(host.id) &&
        !isEphemeralVmFloorHost(host) &&
        !isRuntimeOwnedSshSetupHost(host.id) &&
        !isMergedAwayExecutionHost(host) &&
        // Why: a machine whose other id already holds the project shows that ready row only.
        !host.aliasHostIds?.some((aliasHostId) => readySetupByHost.has(aliasHostId))
    )
    .map((host) => {
      const pendingSetup = pendingSetupByHost.get(host.id)
      // Disconnected hosts cannot confirm setup/capabilities; connection state takes precedence.
      const unavailableDetail =
        getHostHealthUnavailableDetail(host.health) ?? getHostSetupUnavailableDetail(host)
      const isAvailable = unavailableDetail === null
      const connectAction = getHostConnectAction(host)
      return {
        id: `needs-setup:${host.id}`,
        kind: 'needs-setup' as const,
        projectId,
        hostId: host.id,
        label: host.label ? translateHostDisplayLabel(host) : getExecutionHostLabel(host.id),
        detail: unavailableDetail ?? getNeedsSetupDetail(hostLocalKind, pendingSetup),
        isAvailable,
        attention: host.health === 'error',
        canSetLocation: canSetFloorLocation(hostLocalKind !== null, isAvailable, pendingSetup),
        ...(connectAction ? { connectAction } : {})
      }
    })
}

export function isEphemeralVmFloorHost(host: ExecutionHostRegistryEntry | undefined): boolean {
  return host?.kind === 'runtime' && isEphemeralVmRuntimeEnvironment(host)
}

// Runtime-owned ephemeral SSH setups lack host-registry rows; check raw hostId to keep them out of run targets.
function isRuntimeOwnedSshSetupHost(hostId: ExecutionHostId): boolean {
  const parsed = parseExecutionHostId(hostId)
  return parsed?.kind === 'ssh' && isRuntimeOwnedSshTargetId(parsed.targetId)
}

export function getHostSetupUnavailableDetail(
  host: ExecutionHostRegistryEntry,
  t: Translate = translate
): string | null {
  if (host.health === 'blocked') {
    return t(
      'auto.components.settings.RepositoryPane.hostSetupBlockedVersion',
      'Orca server version is incompatible'
    )
  }
  if (host.kind !== 'runtime') {
    return null
  }
  if (!host.capabilities) {
    return t(
      'auto.components.settings.RepositoryPane.hostSetupCheckingCapability',
      'Checking host capabilities'
    )
  }
  if (
    !host.capabilities.includes(PROJECT_HOST_SETUP_RUNTIME_CAPABILITY) ||
    !host.capabilities.includes(WORKSPACE_RUN_CONTEXT_RUNTIME_CAPABILITY)
  ) {
    return t(
      'auto.components.settings.RepositoryPane.hostSetupMissingCapability',
      'Update Orca on this host to set up floors'
    )
  }
  return null
}

function canSetFloorLocation(
  isHostLocal: boolean,
  isAvailable: boolean,
  pendingSetup: FloorHostSetup | undefined
): boolean {
  // Cross-host setup links project identity; host-local repo:<id> has no match, so show status instead of a guaranteed error button.
  if (!isAvailable || isHostLocal) {
    return false
  }
  if (!pendingSetup) {
    return true
  }
  return pendingSetup.setupState === 'not-set-up' || pendingSetup.setupState === 'error'
}

function getHostConnectAction(
  host: ExecutionHostRegistryEntry
): NeedsSetupFloorHostOption['connectAction'] | undefined {
  if (host.health !== 'disconnected' && host.health !== 'error') {
    return undefined
  }
  const parsed = parseExecutionHostId(host.id)
  if (parsed?.kind === 'ssh') {
    return { kind: 'ssh', targetId: parsed.targetId }
  }
  if (parsed?.kind === 'runtime') {
    return { kind: 'runtime', environmentId: parsed.environmentId }
  }
  return undefined
}

function compareFloorHostSetupOptions(a: FloorHostSetupOption, b: FloorHostSetupOption): number {
  if (a.hostId === LOCAL_EXECUTION_HOST_ID && b.hostId !== LOCAL_EXECUTION_HOST_ID) {
    return -1
  }
  if (b.hostId === LOCAL_EXECUTION_HOST_ID && a.hostId !== LOCAL_EXECUTION_HOST_ID) {
    return 1
  }
  const aDetail = a.kind === 'ready' ? a.path : a.detail
  const bDetail = b.kind === 'ready' ? b.path : b.detail
  return a.label.localeCompare(b.label) || aDetail.localeCompare(bDetail)
}
