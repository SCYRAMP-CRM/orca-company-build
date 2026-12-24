import type { ExecutionHostId } from '../../execution-host/execution-host'
import type { Floor, FloorHostSetup } from '../../project/project-types'
import type { Repo } from '../../repository/repo-types'
import { parseWslUncPath } from '../../file-access/wsl-paths'
import {
  isWindowsAbsolutePathLike,
  normalizeRuntimePathForComparison
} from '../../file-access/cross-platform-path'
import { isHostLocalFloorId } from '../../project/host-setup/project-host-setup-projection'
import {
  getFloorSetupExecutionSurface,
  isFloorGroupingMode,
  normalizeFloorGroupingSettings,
  resolveFloorGroupingMode,
  type FloorGroupingSettings
} from '../../project/grouping/project-grouping-settings'

/** The project fields grouping reads. */
export type FloorSectionFloor = Pick<Floor, 'id' | 'displayName'>

/** The host-setup fields grouping and host labels read. */
export type FloorSectionSetup = Pick<
  FloorHostSetup,
  'id' | 'projectId' | 'hostId' | 'repoId' | 'path' | 'displayName' | 'setupMethod'
> &
  Partial<Pick<FloorHostSetup, 'kind' | 'connectionId' | 'executionHostId'>>

export type FloorGroupingModel = {
  projects: readonly Floor[]
  projectHostSetups: readonly FloorHostSetup[]
  /** The viewer's own grouping choices; each viewer passes its own. */
  groupingSettings?: FloorGroupingSettings
}

/** What grouping reads of a model; a paired phone receives only this much. */
export type FloorSectionModel = {
  projects: readonly FloorSectionFloor[]
  projectHostSetups: readonly FloorSectionSetup[]
  groupingSettings?: FloorGroupingSettings
}

export type FloorGroupingIndex = {
  projectById: Map<string, FloorSectionFloor>
  setupByRepoId: Map<string, FloorSectionSetup>
  setups: readonly FloorSectionSetup[]
  /** Every setup per repo id (one id can sit on several hosts); built on first configured lookup. */
  setupsByRepoId?: Map<string, FloorSectionSetup[]>
  groupingSettings: FloorGroupingSettings | undefined
  /** Surfaces holding 2+ clones; only read for checkouts with no resolved mode. */
  legacySplitSurfaceKeys: Set<string>
}

/** The repo fields section grouping, labelling and ordering read. */
export type FloorSectionRepo = {
  id: string
  displayName: string
  path: string
  addedAt?: number
  connectionId?: string | null
  executionHostId?: ExecutionHostId | null
}

/** One project section: its rows, the repo that anchors its header, and every repo it holds. */
export type FloorSectionEntry<Item, R extends FloorSectionRepo = Repo> = {
  label: string
  items: Item[]
  /** Owning-project activity, when display placement files rows under another project. */
  activityItems?: readonly Item[]
  repo?: R
  repoIds: Set<string>
}

const floorGroupingIndexCache = new WeakMap<FloorSectionModel, FloorGroupingIndex | null>()

// Why: provisioned and folder setups are not independent Git checkouts.
function isDistinctUserCheckout(setup: FloorSectionSetup): boolean {
  return setup.setupMethod !== 'provisioned' && setup.kind !== 'folder'
}

// Why: execution target and filesystem namespace independently identify a surface.
function getFloorSetupSurfaceKey(setup: FloorSectionSetup): string {
  return `${setup.projectId}::${setup.hostId}::${getFloorSetupExecutionSurface(setup)}::${getPathSurface(setup)}`
}

// Why: projection twins differ by row identity, not checkout directory.
function getCheckoutIdentity(setup: FloorSectionSetup): string {
  return normalizeRuntimePathForComparison(setup.path.trim()) || setup.repoId || setup.id
}

function getPathSurface(setup: FloorSectionSetup): string {
  const wslPath = parseWslUncPath(setup.path)
  if (wslPath) {
    return `wsl:${wslPath.distro.toLowerCase()}`
  }
  if (isWindowsAbsolutePathLike(setup.path)) {
    return 'windows-host'
  }
  return 'default'
}

export function buildFloorGroupingIndex(model?: FloorSectionModel): FloorGroupingIndex | null {
  if (!model) {
    return null
  }
  const cached = floorGroupingIndexCache.get(model)
  if (cached !== undefined) {
    return cached
  }
  const floors = model.projects ?? []
  const floorHostSetups = model.projectHostSetups ?? []
  if (floors.length === 0 || floorHostSetups.length === 0) {
    floorGroupingIndexCache.set(model, null)
    return null
  }
  const groupingSettings = normalizeFloorGroupingSettings(model.groupingSettings)
  const checkoutsByFloorSurface = new Map<string, Set<string>>()
  // Why: an override moves only its own checkout, so the legacy clone count still includes it.
  const legacyCheckouts = isFloorGroupingMode(groupingSettings?.mode) ? [] : floorHostSetups
  for (const setup of legacyCheckouts) {
    if (!isDistinctUserCheckout(setup)) {
      continue
    }
    const key = getFloorSetupSurfaceKey(setup)
    const existing = checkoutsByFloorSurface.get(key)
    if (existing) {
      existing.add(getCheckoutIdentity(setup))
    } else {
      checkoutsByFloorSurface.set(key, new Set([getCheckoutIdentity(setup)]))
    }
  }
  const legacySplitSurfaceKeys = new Set<string>()
  for (const [surfaceKey, checkouts] of checkoutsByFloorSurface) {
    if (checkouts.size > 1) {
      legacySplitSurfaceKeys.add(surfaceKey)
    }
  }
  const floorById = new Map<string, FloorSectionFloor>()
  for (let i = 0; i < floors.length; i += 1) {
    floorById.set(floors[i].id, floors[i])
  }
  const setupByRepoId = new Map<string, FloorSectionSetup>()
  for (let i = 0; i < floorHostSetups.length; i += 1) {
    setupByRepoId.set(floorHostSetups[i].repoId, floorHostSetups[i])
  }
  const index: FloorGroupingIndex = {
    projectById: floorById,
    setupByRepoId,
    setups: floorHostSetups,
    groupingSettings,
    legacySplitSurfaceKeys
  }
  floorGroupingIndexCache.set(model, index)
  return index
}

/** Whether the checkout heads its own group; every grouping caller, including Settings, follows this rule. */
export function isCheckoutScopedFloorSetup(
  setup: FloorSectionSetup,
  floorIndex: FloorGroupingIndex
): boolean {
  // Folder projects are already one group per checkout.
  if (setup.kind === 'folder' || isHostLocalFloorId(setup.projectId)) {
    return false
  }
  const mode = resolveFloorGroupingMode(setup, floorIndex.groupingSettings)
  if (mode !== undefined) {
    return mode === 'separate'
  }
  return (
    isDistinctUserCheckout(setup) &&
    floorIndex.legacySplitSurfaceKeys.has(getFloorSetupSurfaceKey(setup))
  )
}

function getSetupsByRepoId(floorIndex: FloorGroupingIndex): Map<string, FloorSectionSetup[]> {
  if (floorIndex.setupsByRepoId) {
    return floorIndex.setupsByRepoId
  }
  const setupsByRepoId = new Map<string, FloorSectionSetup[]>()
  for (const setup of floorIndex.setups) {
    const sameRepo = setupsByRepoId.get(setup.repoId)
    if (sameRepo) {
      sameRepo.push(setup)
    } else {
      setupsByRepoId.set(setup.repoId, [setup])
    }
  }
  floorIndex.setupsByRepoId = setupsByRepoId
  return setupsByRepoId
}

// Why: with settings, split a repo id when any of its setups is (as Settings does); unset keeps main's per-registration answer.
function isCheckoutScopedRepo(
  repoId: string,
  setup: FloorSectionSetup,
  floorIndex: FloorGroupingIndex
): boolean {
  if (!floorIndex.groupingSettings) {
    return isCheckoutScopedFloorSetup(setup, floorIndex)
  }
  return (getSetupsByRepoId(floorIndex).get(repoId) ?? [setup]).some((candidate) =>
    isCheckoutScopedFloorSetup(candidate, floorIndex)
  )
}

export type FloorHeaderRevealTarget<R extends Pick<FloorSectionRepo, 'displayName'> = Repo> = {
  key: string
  label: string
  repo?: R
  projectId?: string
}

const NULL_PROJECT_GROUPING_INDEX_KEY: object = {}
const floorGroupingForRepoCache = new WeakMap<
  ReadonlyMap<string, unknown>,
  WeakMap<object, Map<string, FloorHeaderRevealTarget<Pick<FloorSectionRepo, 'displayName'>>>>
>()

export function getFloorGroupingForRepo<R extends Pick<FloorSectionRepo, 'displayName'>>(
  repoId: string,
  repoMap: ReadonlyMap<string, R>,
  floorIndex: FloorGroupingIndex | null
): FloorHeaderRevealTarget<R> {
  const repo = repoMap.get(repoId)
  const indexKey: object = floorIndex ?? NULL_PROJECT_GROUPING_INDEX_KEY
  let byIndex = floorGroupingForRepoCache.get(repoMap)
  let byRepoId = byIndex?.get(indexKey)
  const cached = byRepoId?.get(repoId)
  if (cached && cached.repo === repo) {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: cached under this exact repoMap whose values are R, and cached.repo === repo.
    return cached as FloorHeaderRevealTarget<R>
  }
  const setup = floorIndex?.setupByRepoId.get(repoId)
  const floor = setup ? floorIndex?.projectById.get(setup.projectId) : undefined
  let result: FloorHeaderRevealTarget<R>
  if (!setup || !floor) {
    result = {
      key: `repo:${repoId}`,
      label: repo?.displayName ?? 'Unknown',
      repo
    }
  } else if (floorIndex && isCheckoutScopedRepo(repoId, setup, floorIndex)) {
    result = {
      key: `project:${floor.id}::setup:${repoId}`,
      label: repo?.displayName ?? setup.displayName,
      repo,
      projectId: floor.id
    }
  } else {
    result = {
      key: `project:${floor.id}`,
      label: floor.displayName,
      repo,
      projectId: floor.id
    }
  }
  if (!byIndex) {
    byIndex = new WeakMap()
    floorGroupingForRepoCache.set(repoMap, byIndex)
  }
  if (!byRepoId) {
    byRepoId = new Map()
    byIndex.set(indexKey, byRepoId)
  }
  byRepoId.set(repoId, result)
  return result
}

export function getFloorHeaderRevealTarget(
  repoId: string,
  repoMap: Map<string, Repo>,
  floorGrouping?: FloorGroupingModel
): FloorHeaderRevealTarget {
  return getFloorGroupingForRepo(repoId, repoMap, buildFloorGroupingIndex(floorGrouping))
}
