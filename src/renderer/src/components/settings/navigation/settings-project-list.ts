import type { Floor, FloorHostSetup } from '../../../../../shared/project/project-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { projectHostSetupProjectionFromRepos } from '../../../../../shared/project/host-setup/project-host-setup-projection'
import { getRepoHostIdentityForParts } from '../../../../../shared/repository/repo-host-identity'
import { normalizeRuntimePathForComparison } from '../../../../../shared/file-access/cross-platform-path'
import { isFolderRepo } from '../../../../../shared/repository/repo-kind'
import type { ProjectGroupingModel } from '../../../../../shared/sidebar-list/sections/project-section-grouping'

export type SettingsFloor = {
  project: Floor
  setups: FloorHostSetup[]
  representativeRepoId: string
  selectionKey: string
}

function getCheckoutSelectionKey(floorId: string, repoId: string): string {
  return `${floorId}::setup:${repoId}`
}

/** Carry the latest explicit host pick across split/unsplit selection keys while that host remains present. */
export function getSettingsEntryHostSelection(
  settingsFloor: SettingsFloor,
  hostSelection: Readonly<Record<string, ExecutionHostId>>,
  setupSelection: Readonly<Record<string, string>>
): { hostId: ExecutionHostId | undefined; setupId: string | undefined } {
  const { selectionKey, setups } = settingsFloor
  const keys = new Set([
    selectionKey,
    ...setups.map((setup) => getCheckoutSelectionKey(selectionKey, setup.repoId))
  ])
  // Selection records are ordered by the store's last explicit pick, including alias keys.
  for (const key of Object.keys(hostSelection).toReversed()) {
    if (!keys.has(key)) {
      continue
    }
    const hostId = hostSelection[key]
    const setupId = setupSelection[key]
    const setup = setups.find(
      (candidate) =>
        candidate.hostId === hostId &&
        (!setupId || candidate.id === setupId || candidate.repoId === setupId)
    )
    if (setup) {
      return { hostId, setupId: setup.id }
    }
  }
  return { hostId: undefined, setupId: undefined }
}

export type SettingsFloorRemovalScope = 'project' | 'checkout'

/** Prefer local, then lowest repo ID, to keep navigation and pane identity stable until that repo is removed. */
export function getSettingsFloorRepresentativeRepoId(setups: readonly FloorHostSetup[]): string {
  const localSetup = setups.find(
    (setup) => setup.hostId === LOCAL_EXECUTION_HOST_ID && setup.repoId.trim().length > 0
  )
  if (localSetup) {
    return localSetup.repoId
  }
  let lowest = ''
  for (const setup of setups) {
    const repoId = setup.repoId.trim()
    if (repoId.length > 0 && (lowest === '' || repoId < lowest)) {
      lowest = repoId
    }
  }
  return lowest
}

export function buildSettingsFloorList(
  repos: readonly Repo[],
  floorGrouping?: ProjectGroupingModel
): SettingsFloor[] {
  const projection = projectHostSetupProjectionFromRepos(
    // Folders keep their own identity even if a former Git registration left metadata behind.
    repos.map((repo) =>
      isFolderRepo(repo)
        ? { ...repo, upstream: undefined, gitRemoteIdentity: undefined, repoIcon: undefined }
        : repo
    )
  )
  const floorById = new Map(projection.projects.map((floor) => [floor.id, floor]))
  const suppliedSetupByCheckout = new Map(
    floorGrouping?.projectHostSetups.map((setup) => [getSettingsSetupCheckoutKey(setup), setup])
  )
  // Index once per refresh to avoid quadratic scans across projects.
  const entriesByKey = new Map<string, Omit<SettingsFloor, 'representativeRepoId'>>()
  for (const derivedSetup of projection.setups) {
    const setup =
      suppliedSetupByCheckout.get(getSettingsSetupCheckoutKey(derivedSetup)) ?? derivedSetup
    const floor = floorById.get(derivedSetup.projectId)
    if (!floor) {
      continue
    }
    const key = floor.id
    const entry = entriesByKey.get(key)
    if (entry) {
      entry.setups.push(setup)
    } else {
      entriesByKey.set(key, {
        selectionKey: key,
        project: floor,
        setups: [setup]
      })
    }
  }
  return [...entriesByKey.values()].map((entry) => ({
    ...entry,
    representativeRepoId: getSettingsFloorRepresentativeRepoId(entry.setups)
  }))
}

export function getSettingsSetupCheckoutKey(setup: FloorHostSetup): string {
  return `${getRepoHostIdentityForParts(setup.repoId, setup.hostId)}\0${normalizeRuntimePathForComparison(setup.path.trim())}`
}

/** Validate saved host selection against live setups; fall back to local, ready, then first. */
export function resolveEffectiveFloorHost(
  setups: readonly FloorHostSetup[],
  selectedHostId: ExecutionHostId | undefined
): ExecutionHostId | undefined {
  if (setups.length === 0) {
    return undefined
  }
  if (selectedHostId && setups.some((setup) => setup.hostId === selectedHostId)) {
    return selectedHostId
  }
  const localSetup = setups.find((setup) => setup.hostId === LOCAL_EXECUTION_HOST_ID)
  if (localSetup) {
    return localSetup.hostId
  }
  const readySetup = setups.find((setup) => setup.setupState === 'ready')
  return (readySetup ?? setups[0]).hostId
}

/** Map host repo IDs to collapsed panes for repository deep links. */
export function buildRepoIdToRepresentative(floors: readonly SettingsFloor[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const settingsFloor of floors) {
    for (const setup of settingsFloor.setups) {
      if (setup.repoId.trim().length > 0) {
        map.set(setup.repoId, settingsFloor.representativeRepoId)
      }
    }
  }
  return map
}

/** Which entry, host and setup row a Settings deep link opens. */
export type SettingsFloorHostSelection = {
  selectionKey: string
  hostId: ExecutionHostId
  setupId: string
}

/** Resolve deep links to their exact setup: one host can own several (e.g. Windows + WSL clones). */
export function buildRepoIdToHostSelection(
  floors: readonly SettingsFloor[]
): Map<string, SettingsFloorHostSelection> {
  const map = new Map<string, SettingsFloorHostSelection>()
  for (const settingsFloor of floors) {
    for (const setup of settingsFloor.setups) {
      if (setup.repoId.trim().length > 0 && !map.has(setup.repoId)) {
        map.set(setup.repoId, {
          selectionKey: settingsFloor.selectionKey,
          hostId: setup.hostId,
          setupId: setup.id
        })
      }
    }
  }
  return map
}

export function getSettingsTargetHostSelection(
  floors: readonly SettingsFloor[],
  repoId: string,
  hostId: ExecutionHostId
): SettingsFloorHostSelection | null {
  for (const settingsFloor of floors) {
    const setup = settingsFloor.setups.find(
      (candidate) => candidate.repoId === repoId && candidate.hostId === hostId
    )
    if (setup) {
      return { selectionKey: settingsFloor.selectionKey, hostId, setupId: setup.id }
    }
  }
  return null
}

/** Repo IDs may contain hyphens; match known IDs longest-first in subsection links. */
export function resolveSettingsTargetRepoId(
  target: { repoId: string | null; sectionId?: string },
  repoIds: Iterable<string>
): string | null {
  if (target.repoId) {
    return target.repoId
  }
  const sectionId = target.sectionId
  if (!sectionId || !sectionId.startsWith('repo-')) {
    return null
  }
  let best: string | null = null
  for (const repoId of repoIds) {
    if (sectionId === `repo-${repoId}` || sectionId.startsWith(`repo-${repoId}-`)) {
      if (best === null || repoId.length > best.length) {
        best = repoId
      }
    }
  }
  return best
}

/** Remove sequentially to avoid interleaved teardown/projection updates; planned hosts have no repo to remove. */
export async function removeSettingsFloorFromAllHosts(
  setups: readonly FloorHostSetup[],
  removeFloor: (
    repoId: string,
    options: { hostId: ExecutionHostId; errorFeedback?: 'toast' | 'silent' }
  ) => Promise<void>
): Promise<void> {
  for (const setup of setups) {
    if (setup.repoId.trim().length > 0) {
      // Surface failures from user-initiated removal.
      await removeFloor(setup.repoId, { hostId: setup.hostId, errorFeedback: 'toast' })
    }
  }
}

/** Keep pane rendering and hook loading on the same repo ID and host, including same-ID self-pairs. */
export function getSettingsFloorHostRepo(
  settingsFloor: SettingsFloor,
  repos: readonly Repo[],
  selectedHostId: ExecutionHostId | undefined,
  selectedSetupId?: string
): Repo | undefined {
  const effectiveSetup = getSettingsFloorSelectedSetup(
    settingsFloor.setups,
    selectedHostId,
    selectedSetupId
  )
  if (!effectiveSetup) {
    return undefined
  }
  return (
    repos.find(
      (repo) =>
        repo.id === effectiveSetup.repoId && getRepoExecutionHostId(repo) === effectiveSetup.hostId
    ) ??
    repos.find((repo) => repo.id === effectiveSetup.repoId) ??
    repos.find((repo) => repo.id === settingsFloor.representativeRepoId)
  )
}

export function getSettingsFloorSelectedSetup(
  setups: readonly FloorHostSetup[],
  selectedHostId: ExecutionHostId | undefined,
  selectedSetupId: string | undefined
): FloorHostSetup | undefined {
  const effectiveHostId = resolveEffectiveFloorHost(setups, selectedHostId)
  return (
    setups.find((setup) => setup.id === selectedSetupId && setup.hostId === effectiveHostId) ??
    setups.find((setup) => setup.hostId === effectiveHostId)
  )
}
