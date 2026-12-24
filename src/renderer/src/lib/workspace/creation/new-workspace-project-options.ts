import { projectHostSetupProjectionFromRepos } from '../../../../../shared/project/host-setup/project-host-setup-projection'
import type { FloorGroupingSettings } from '../../../../../shared/project/grouping/project-grouping-settings'
import type { FloorGroup } from '../../../../../shared/project/groups/project-group-types'
import type { Floor, FloorHostSetup } from '../../../../../shared/project/project-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { isClipboardTextByteLengthOverLimit } from '../../../../../shared/clipboard/clipboard-text'
import type { ExecutionHostRegistryEntry } from '../../../../../shared/execution-host/execution-host-registry-entry'
import {
  getExecutionHostLabel,
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import {
  buildProjectGroupingIndex,
  isCheckoutScopedProjectSetup
} from '../../../../../shared/sidebar-list/sections/project-section-grouping'
import {
  getDuplicateFloorDetailsById,
  type FloorSetupDirectory
} from './new-workspace-duplicate-project-details'

export const NEW_WORKSPACE_PROJECT_GROUP_OPTION_PREFIX = 'project-group:'
const NEW_WORKSPACE_PROJECT_CHECKOUT_OPTION_PREFIX = 'project-checkout:'

/** One of several same-host checkouts of a project; the sidebar shows each as its own section. */
export type NewWorkspaceFloorCheckout = {
  projectHostSetupId: string
  hostId: ExecutionHostId
  repoId: string
}

export type NewWorkspaceFloorOption =
  | {
      kind: 'project'
      id: string
      projectId: string
      displayName: string
      badgeColor: string
      repo?: Repo
      detail: string
      checkout?: NewWorkspaceFloorCheckout
    }
  | {
      kind: 'project-group'
      id: string
      projectGroupId: string
      displayName: string
      badgeColor: string
      detail: string
      parentPath: string
      connectionId: string | null
    }

export const NEW_WORKSPACE_PROJECT_OPTION_QUERY_MAX_BYTES = 2 * 1024

export function isNewWorkspaceFloorOptionQueryTooLarge(
  query: string,
  maxBytes = NEW_WORKSPACE_PROJECT_OPTION_QUERY_MAX_BYTES
): boolean {
  return isClipboardTextByteLengthOverLimit(query, maxBytes)
}

type BuildNewWorkspaceFloorOptionsInput = {
  projects: readonly Floor[]
  projectHostSetups: readonly FloorHostSetup[]
  eligibleRepos: readonly Repo[]
  hosts?: readonly Pick<ExecutionHostRegistryEntry, 'id' | 'label'>[]
  groupingSettings?: FloorGroupingSettings
}

export type BuildNewWorkspaceCreateTargetOptionsInput = BuildNewWorkspaceFloorOptionsInput & {
  projectGroups: readonly FloorGroup[]
}

function getFloorModel({
  projects,
  projectHostSetups,
  eligibleRepos
}: BuildNewWorkspaceFloorOptionsInput): {
  projects: readonly Floor[]
  projectHostSetups: readonly FloorHostSetup[]
} {
  if (projects.length > 0 || projectHostSetups.length > 0) {
    return { projects, projectHostSetups }
  }
  const projection = projectHostSetupProjectionFromRepos(eligibleRepos)
  return {
    projects: projection.projects,
    projectHostSetups: projection.setups
  }
}

function getFloorDetail(floor: Floor, readySetupCount: number): string {
  if (floor.providerIdentity) {
    return `${floor.providerIdentity.owner}/${floor.providerIdentity.repo}`
  }
  if (readySetupCount > 1) {
    return `${readySetupCount} hosts configured`
  }
  return 'Floor'
}

export function buildNewWorkspaceFloorOptions(
  input: BuildNewWorkspaceFloorOptionsInput
): NewWorkspaceFloorOption[] {
  const { eligibleRepos } = input
  const { projects, projectHostSetups } = getFloorModel(input)
  const eligibleRepoById = new Map(eligibleRepos.map((repo) => [repo.id, repo]))
  const hostLabelById = new Map((input.hosts ?? []).map((host) => [host.id, host.label]))
  const liveHostIds = input.hosts ? new Set(input.hosts.map((host) => host.id)) : null
  const groupingIndex = buildProjectGroupingIndex({
    projects,
    projectHostSetups,
    groupingSettings: input.groupingSettings
  })
  const readySetupCountsByFloorId = new Map<string, number>()
  const representativeRepoByFloorId = new Map<string, Repo>()
  const setupDirectoriesByFloorId = new Map<string, FloorSetupDirectory[]>()
  const checkoutSetups: FloorHostSetup[] = []

  for (const setup of projectHostSetups) {
    const eligibleRepo = eligibleRepoById.get(setup.repoId)
    if (
      setup.setupState !== 'ready' ||
      !eligibleRepo ||
      (liveHostIds && !liveHostIds.has(setup.hostId))
    ) {
      continue
    }
    // Why: same-host checkouts of one remote share a project id; each stays selectable, as in the sidebar.
    if (groupingIndex && isCheckoutScopedProjectSetup(setup, groupingIndex)) {
      checkoutSetups.push(setup)
      continue
    }
    readySetupCountsByFloorId.set(
      setup.projectId,
      (readySetupCountsByFloorId.get(setup.projectId) ?? 0) + 1
    )
    const existingRepresentative = representativeRepoByFloorId.get(setup.projectId)
    if (!existingRepresentative || setup.hostId === LOCAL_EXECUTION_HOST_ID) {
      representativeRepoByFloorId.set(setup.projectId, eligibleRepo)
    }
    const directories = setupDirectoriesByFloorId.get(setup.projectId) ?? []
    directories.push({ path: setup.path, hostId: setup.hostId })
    setupDirectoriesByFloorId.set(setup.projectId, directories)
  }

  const options = projects
    .filter((floor) => (readySetupCountsByFloorId.get(floor.id) ?? 0) > 0)
    .map((floor) => ({
      kind: 'project' as const,
      id: floor.id,
      projectId: floor.id,
      displayName: floor.displayName,
      badgeColor: floor.badgeColor,
      repo: representativeRepoByFloorId.get(floor.id),
      detail: getFloorDetail(floor, readySetupCountsByFloorId.get(floor.id) ?? 0),
      detailSource: floor.providerIdentity ? ('provider' as const) : ('generic' as const)
    }))

  const duplicateFloorDetailsById = getDuplicateFloorDetailsById(
    options,
    setupDirectoriesByFloorId,
    hostLabelById
  )

  const floorById = new Map(projects.map((floor) => [floor.id, floor]))
  const checkoutOptions = checkoutSetups.flatMap((setup) => {
    const floor = floorById.get(setup.projectId)
    const checkoutRepo = eligibleRepoById.get(setup.repoId)
    return floor
      ? [
          {
            kind: 'project' as const,
            id: getFloorCheckoutOptionId(setup),
            projectId: floor.id,
            displayName: checkoutRepo?.displayName || setup.displayName,
            badgeColor: floor.badgeColor,
            repo: checkoutRepo,
            detail: getCheckoutDetail(setup, hostLabelById),
            checkout: { projectHostSetupId: setup.id, hostId: setup.hostId, repoId: setup.repoId }
          }
        ]
      : []
  })

  return [
    ...options.map(({ detailSource: _detailSource, ...option }) => {
      const directoryDetail = duplicateFloorDetailsById.get(option.id)
      return directoryDetail ? { ...option, detail: directoryDetail } : option
    }),
    ...checkoutOptions
  ].sort((a, b) => a.displayName.localeCompare(b.displayName) || a.detail.localeCompare(b.detail))
}

// Why: a remote host's checkouts can share a name and path with this Mac's, so name the host.
function getCheckoutDetail(
  setup: Pick<FloorHostSetup, 'hostId' | 'path'>,
  hostLabelById: ReadonlyMap<ExecutionHostId, string>
): string {
  if (setup.hostId === LOCAL_EXECUTION_HOST_ID) {
    return setup.path
  }
  const hostLabel = hostLabelById.get(setup.hostId)?.trim() || getExecutionHostLabel(setup.hostId)
  return `${hostLabel} · ${setup.path}`
}

// Setup ids can repeat across hosts, so a checkout is keyed by both.
function getCheckoutKey(floorHostSetupId: string, hostId: ExecutionHostId): string {
  return JSON.stringify([hostId, floorHostSetupId])
}

function getFloorCheckoutOptionId(setup: Pick<FloorHostSetup, 'id' | 'hostId'>): string {
  return `${NEW_WORKSPACE_PROJECT_CHECKOUT_OPTION_PREFIX}${getCheckoutKey(setup.id, setup.hostId)}`
}

/** The picker row for the composer's resolved setup: its checkout row when it has one, else its project row. */
export function getSelectedNewWorkspaceFloorOptionId(
  options: readonly NewWorkspaceFloorOption[],
  selectedFloorId: string | null,
  floorHostSetupId: string | null | undefined,
  hostId: ExecutionHostId | null | undefined
): string | null {
  const checkoutOption = options.find(
    (option) =>
      option.kind === 'project' &&
      option.checkout !== undefined &&
      option.checkout.projectHostSetupId === floorHostSetupId &&
      option.checkout.hostId === hostId
  )
  return checkoutOption?.id ?? selectedFloorId
}

/** Setups a project row stands for; its checkout rows own the rest. */
export function getFloorRowHostSetups(
  options: readonly NewWorkspaceFloorOption[],
  floorHostSetups: readonly FloorHostSetup[]
): readonly FloorHostSetup[] {
  const checkoutKeys = new Set(
    options.flatMap((option) =>
      option.kind === 'project' && option.checkout
        ? [getCheckoutKey(option.checkout.projectHostSetupId, option.checkout.hostId)]
        : []
    )
  )
  return checkoutKeys.size === 0
    ? floorHostSetups
    : floorHostSetups.filter((setup) => !checkoutKeys.has(getCheckoutKey(setup.id, setup.hostId)))
}

function getFloorGroupOptionId(floorGroupId: string): string {
  return `${NEW_WORKSPACE_PROJECT_GROUP_OPTION_PREFIX}${floorGroupId}`
}

export function getFloorGroupIdFromNewWorkspaceOptionId(optionId: string): string | null {
  return optionId.startsWith(NEW_WORKSPACE_PROJECT_GROUP_OPTION_PREFIX)
    ? optionId.slice(NEW_WORKSPACE_PROJECT_GROUP_OPTION_PREFIX.length)
    : null
}

function getFloorGroupDetail(group: FloorGroup): string {
  return group.parentPath?.trim() || 'Repo group'
}

/** Require actionable hosts for folder selection, draft restore and retention of an existing pick. */
export function findActionableFolderFloorGroup({
  projectGroups,
  groupId,
  actionableHostIds
}: {
  projectGroups: readonly FloorGroup[]
  groupId: string | null | undefined
  actionableHostIds: ReadonlySet<ExecutionHostId>
}): FloorGroup | null {
  if (!groupId) {
    return null
  }
  return (
    projectGroups.find(
      (group) =>
        group.id === groupId &&
        Boolean(group.parentPath?.trim()) &&
        actionableHostIds.has(getRepoExecutionHostId(group))
    ) ?? null
  )
}

export function buildNewWorkspaceCreateTargetOptions({
  projectGroups,
  ...floorInput
}: BuildNewWorkspaceCreateTargetOptionsInput): NewWorkspaceFloorOption[] {
  const floorOptions = buildNewWorkspaceFloorOptions(floorInput)
  const liveHostIds = floorInput.hosts ? new Set(floorInput.hosts.map((host) => host.id)) : null
  const groupOptions = projectGroups
    .filter(
      (group) =>
        Boolean(group.parentPath?.trim()) &&
        (!liveHostIds || liveHostIds.has(getRepoExecutionHostId(group)))
    )
    .map((group) => ({
      kind: 'project-group' as const,
      id: getFloorGroupOptionId(group.id),
      projectGroupId: group.id,
      displayName: group.name,
      badgeColor: group.color ?? 'var(--muted-foreground)',
      detail: getFloorGroupDetail(group),
      parentPath: group.parentPath?.trim() ?? '',
      connectionId: group.connectionId ?? null
    }))

  return [...floorOptions, ...groupOptions].sort(
    (a, b) =>
      a.displayName.localeCompare(b.displayName) ||
      a.detail.localeCompare(b.detail) ||
      a.id.localeCompare(b.id)
  )
}
