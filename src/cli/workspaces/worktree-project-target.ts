import {
  normalizeExecutionHostId,
  type ParsedExecutionHost
} from '../../shared/execution-host/execution-host'
import type { FloorHostSetup } from '../../shared/project/project-types'
import { hostFilterMatchesHostId, resolveHostFlagTarget } from '../hosts/execution-host-flag'
import { findFloorSetups, setupHostId } from '../projects/project-selector'
import type { RuntimeClient } from '../runtime/client'
import { RuntimeClientError } from '../runtime/connection/types'
import { getPresentStringFlag } from '../arguments/flags'
import { getFolderWorkspaceMissingRepoError } from '../workspace-selection/caller-folder-workspace'

export type FloorCreateTarget = {
  repoSelector: string
  /** Repo ids can be shared across hosts. */
  repoHostId: string
  setup: FloorHostSetup
}

export function hasWorkspaceFloorTarget(flags: Map<string, string | boolean>): boolean {
  return flags.has('project') || flags.has('host') || flags.has('project-host-setup')
}

export function assertWorkspaceTargetFlagsCompatible(flags: Map<string, string | boolean>): void {
  const hasFloorTarget = hasWorkspaceFloorTarget(flags)
  if (flags.has('repo') && hasFloorTarget) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Choose either --repo or floor target flags, not both.'
    )
  }
  if (flags.has('host') && !flags.has('project') && !flags.has('project-host-setup')) {
    throw new RuntimeClientError(
      'invalid_argument',
      '--host requires --floor unless --floor-host-setup is provided.'
    )
  }
}

// Prefer the exact runtime stamp over its local alias when both setups exist.
function selectSetupOnHost(
  candidates: readonly FloorHostSetup[],
  host: ParsedExecutionHost | undefined,
  selectorLabel: string
): FloorHostSetup | undefined {
  if (host) {
    return (
      candidates.find((candidate) => normalizeExecutionHostId(candidate.hostId) === host.id) ??
      candidates.find((candidate) => hostFilterMatchesHostId(host, candidate.hostId))
    )
  }
  // Infer a sole host, but never choose between multiple hosts without an explicit selector.
  const hostIds = new Set(candidates.map(setupHostId))
  if (hostIds.size <= 1) {
    return candidates[0]
  }
  throw new RuntimeClientError(
    'invalid_argument',
    `Ambiguous ${selectorLabel}: it is set up on ${hostIds.size} hosts. Pass --host to choose one.`,
    {
      knownProjectHostSetups: candidates.map(summarizeSetup),
      nextSteps: [
        ...candidates.map(
          (candidate) => `Use --host ${setupHostId(candidate)} for ${candidate.path}.`
        ),
        'Run `orca host list` to see every machine you can target and the flag for each.'
      ]
    }
  )
}

function summarizeSetup(setup: FloorHostSetup): {
  id: string
  hostId: string
  path: string
} {
  return { id: setup.id, hostId: setupHostId(setup), path: setup.path }
}

export async function resolveFloorCreateTarget(
  flags: Map<string, string | boolean>,
  client: RuntimeClient
): Promise<FloorCreateTarget | undefined> {
  const floorHostSetupId = getPresentStringFlag(flags, 'project-host-setup')
  const floorId = getPresentStringFlag(flags, 'project')
  const host = await resolveHostFlagTarget(flags, client)
  if (!floorHostSetupId && !floorId && !host) {
    return undefined
  }
  let result: Awaited<ReturnType<typeof client.call<{ setups: FloorHostSetup[] }>>>
  try {
    result = await client.call<{ setups: FloorHostSetup[] }>('projectHostSetup.list')
  } catch (error) {
    if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
      throw new RuntimeClientError(
        'incompatible_runtime',
        'This Orca server does not support floor host setup yet. Update Orca on the server and try again.'
      )
    }
    throw error
  }
  const ready = result.result.setups.filter((candidate) => candidate.setupState === 'ready')
  // Match against every setup so an exact id with no ready setup never falls through to a name.
  const candidates =
    floorId === undefined || floorHostSetupId
      ? []
      : (await findFloorSetups(client, result.result.setups, floorId)).filter(
          (candidate) => candidate.setupState === 'ready'
        )
  // Setup ids are scoped to a host, so --host must disambiguate them too.
  const setup = floorHostSetupId
    ? selectSetupOnHost(
        ready.filter((candidate) => candidate.id === floorHostSetupId),
        host,
        `--project-host-setup ${floorHostSetupId}`
      )
    : selectSetupOnHost(candidates, host, `--project ${floorId}`)
  if (!setup) {
    if (floorHostSetupId) {
      throw new RuntimeClientError(
        'invalid_argument',
        `Floor host setup is not ready or was not found: ${floorHostSetupId}${host ? ` on ${host.id}` : ''}`
      )
    }
    if (candidates.length === 0) {
      throw new RuntimeClientError(
        'invalid_argument',
        `No ready setup found for --project ${floorId} on any host.`,
        {
          nextSteps: [
            'Run `orca floor list` for floor ids and names, and `orca floor setups` for where each is set up.'
          ]
        }
      )
    }
    throw new RuntimeClientError(
      'invalid_argument',
      `Floor is not set up on the selected host: ${floorId}${host ? ` on ${host.id}` : ''}`,
      {
        knownProjectHostSetups: candidates.map(summarizeSetup),
        nextSteps: candidates.map(
          (candidate) => `Use --host ${setupHostId(candidate)} for ${candidate.path}.`
        )
      }
    )
  }
  return {
    repoSelector: `id:${setup.repoId}`,
    repoHostId: setupHostId(setup),
    setup
  }
}

// Why the worktree id, not the selector: a host-scoped `identity:` selector carries no repo id.
function getRepoSelectorFromWorktreeId(worktreeId: string | undefined): string | undefined {
  const separatorIndex = worktreeId?.indexOf('::') ?? -1
  if (!worktreeId || separatorIndex <= 0) {
    return undefined
  }
  return `id:${worktreeId.slice(0, separatorIndex)}`
}

/** Forward repoHostId with the repo in every lookup; the same repo can exist on multiple hosts. */
export type CliRepoTarget = { repo: string; repoHostId?: string }

export async function getCreateRepoTarget(
  flags: Map<string, string | boolean>,
  cwdParentWorktree: { worktreeId: string } | undefined,
  client: RuntimeClient,
  resolvedParentWorkspace?: string
): Promise<CliRepoTarget> {
  const floorTarget = await resolveFloorCreateTarget(flags, client)
  if (floorTarget) {
    return { repo: floorTarget.repoSelector, repoHostId: floorTarget.repoHostId }
  }
  const explicitRepo = getPresentStringFlag(flags, 'repo')
  if (explicitRepo) {
    return { repo: explicitRepo }
  }
  const inferredRepo = getRepoSelectorFromWorktreeId(cwdParentWorktree?.worktreeId)
  if (inferredRepo) {
    return { repo: inferredRepo }
  }
  const folderError = await getFolderWorkspaceMissingRepoError(
    client,
    flags,
    resolvedParentWorkspace
  )
  if (folderError) {
    throw folderError
  }
  throw new RuntimeClientError(
    'invalid_argument',
    'Missing repo selector. Pass --repo or run from inside an Orca-managed worktree.'
  )
}
