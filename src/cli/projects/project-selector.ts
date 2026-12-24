import { normalizeExecutionHostId } from '../../shared/execution-host/execution-host'
import type { Floor, FloorHostSetup } from '../../shared/project/project-types'
import { normalizeTypedName } from '../../shared/text/typed-name-normalization'
import type { RuntimeClient } from '../runtime/client'
import { RuntimeClientError } from '../runtime/connection/types'

function matchesName(value: string | undefined, selector: string): boolean {
  return value !== undefined && normalizeTypedName(value) === normalizeTypedName(selector)
}

export function setupHostId(setup: FloorHostSetup): string {
  return normalizeExecutionHostId(setup.hostId) ?? setup.hostId
}

export async function findFloorSetups(
  client: RuntimeClient,
  setups: readonly FloorHostSetup[],
  floorSelector: string
): Promise<FloorHostSetup[]> {
  const byId = setups.filter((candidate) => candidate.projectId === floorSelector)
  if (byId.length > 0) {
    return byId
  }
  const floors = await listFloorsUnlessUnsupported(client)
  if (floors === null) {
    return legacyNameMatchedSetups(setups, floorSelector)
  }
  // An exact id must not fall through to another project whose name equals it.
  if (floors.some((floor) => floor.id === floorSelector)) {
    return []
  }
  const named = floors.filter((floor) => matchesName(floor.displayName, floorSelector))
  assertFloorNameUnambiguous(named, floorSelector)
  const matchedId = named[0]?.id
  return matchedId === undefined
    ? []
    : setups.filter((candidate) => candidate.projectId === matchedId)
}

/** Unknown selectors pass through for the server to resolve. */
export async function resolveFloorIdSelector(
  client: RuntimeClient,
  floorSelector: string
): Promise<string> {
  let floors: Floor[]
  try {
    floors = (await client.call<{ projects: Floor[] }>('project.list')).result.projects
  } catch {
    // Failed name lookup must not prevent a valid id from reaching the server.
    return floorSelector
  }
  if (floors.some((floor) => floor.id === floorSelector)) {
    return floorSelector
  }
  const named = floors.filter((floor) => matchesName(floor.displayName, floorSelector))
  assertFloorNameUnambiguous(named, floorSelector)
  return named[0]?.id ?? floorSelector
}

function assertFloorNameUnambiguous(named: readonly Floor[], floorSelector: string): void {
  if (named.length <= 1) {
    return
  }
  throw new RuntimeClientError(
    'invalid_argument',
    `Ambiguous --project ${floorSelector}: ${named.length} projects are named that. Use the project id.`,
    {
      knownProjects: named.map((floor) => ({ id: floor.id, name: floor.displayName })),
      nextSteps: named.map((floor) => `Use --project ${floor.id} for ${floor.displayName}.`)
    }
  )
}

// Older servers expose only setup display names, which name repos rather than projects.
function legacyNameMatchedSetups(
  setups: readonly FloorHostSetup[],
  floorSelector: string
): FloorHostSetup[] {
  const matched = setups.filter((candidate) => matchesName(candidate.displayName, floorSelector))
  const floorIds = [...new Set(matched.map((candidate) => candidate.projectId))]
  // Repo folder names can collide across projects; never guess between them.
  if (floorIds.length <= 1) {
    return matched
  }
  throw new RuntimeClientError(
    'invalid_argument',
    `Ambiguous --project ${floorSelector}: ${floorIds.length} projects have a setup named that. Use the project id.`,
    {
      knownProjects: floorIds.map((id) => ({ id })),
      nextSteps: floorIds.map((id) => `Use --project ${id}.`)
    }
  )
}

/** Null when the server has no project.list at all, as opposed to no matching project. */
async function listFloorsUnlessUnsupported(client: RuntimeClient): Promise<Floor[] | null> {
  try {
    return (await client.call<{ projects: Floor[] }>('project.list')).result.projects
  } catch (error) {
    // Only a version gap permits the weaker name match; propagate network and permission failures.
    if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
      return null
    }
    throw error
  }
}
