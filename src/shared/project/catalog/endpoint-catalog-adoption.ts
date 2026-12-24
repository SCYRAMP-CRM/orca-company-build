// The host stamp rows take entering a client's all-host catalog; shared so the phone matches the desktop.
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId
} from '../../execution-host/execution-host'
import {
  normalizeFloorHostSetupRow,
  normalizeFloorHostSetupRows,
  normalizeFloorRows
} from './project-catalog-row-normalization'
import type { ProjectHostSetupProjection } from '../host-setup/project-host-setup-projection'
import type { Floor, FloorHostSetup } from '../project-types'
import type { Repo } from '../../repository/repo-types'
import type { RuntimeClientTarget } from '../../remote-runtime/host-catalog/runtime-client-target'

export function adoptEndpointRepo(target: RuntimeClientTarget, repo: Repo): Repo {
  if (target.kind === 'environment') {
    // `connectionId` survives: on a server's row it names that server's nested SSH target.
    return { ...repo, executionHostId: toRuntimeExecutionHostId(target.environmentId) }
  }
  if (repo.connectionId) {
    return { ...repo, executionHostId: getRepoExecutionHostId(repo) }
  }
  return repo.executionHostId ? repo : { ...repo, executionHostId: LOCAL_EXECUTION_HOST_ID }
}

export function adoptEndpointFloorHostSetup(
  target: RuntimeClientTarget,
  setup: FloorHostSetup
): FloorHostSetup {
  // Normalize every setup crossing IPC/RPC here; remote declared types are not validation.
  const adopted = normalizeFloorHostSetupRow(setup)
  if (target.kind !== 'environment') {
    return adopted
  }
  const hostId = toRuntimeExecutionHostId(target.environmentId)
  const executionHostId = adopted.executionHostId ?? adopted.hostId
  return {
    ...adopted,
    hostId,
    executionHostId: executionHostId === LOCAL_EXECUTION_HOST_ID ? hostId : executionHostId,
    runtimeOwnerEnvironmentId: target.environmentId,
    // Why: paired clients route through the HUB and must not treat its private SSH target as client-local configuration.
    connectionId: null
  }
}

export function adoptEndpointFloor(target: RuntimeClientTarget, floor: Floor): Floor {
  if (target.kind === 'local') {
    return floor
  }
  const hostId = toRuntimeExecutionHostId(target.environmentId)
  if (!floor.members?.some((member) => member.sourceHostId === LOCAL_EXECUTION_HOST_ID)) {
    return floor
  }
  return {
    ...floor,
    members: floor.members.map((member) =>
      member.sourceHostId === LOCAL_EXECUTION_HOST_ID ? { ...member, sourceHostId: hostId } : member
    )
  }
}

/** Translates client-projected endpoint host bindings for outbound writes:
 *  - Members owned by the destination endpoint become endpoint-local (`local`).
 *  - Members owned by the desktop (`local`) have their desktop-local path stripped so the remote server cannot claim it. */
export function translateFloorMembersForEndpoint(
  target: RuntimeClientTarget,
  members: Floor['members']
): Floor['members'] {
  if (target.kind === 'local' || !members) {
    return members
  }
  const hostId = toRuntimeExecutionHostId(target.environmentId)
  return members.map((member) => {
    if (member.sourceHostId === hostId) {
      return { ...member, sourceHostId: LOCAL_EXECUTION_HOST_ID }
    }
    if (member.sourceHostId === LOCAL_EXECUTION_HOST_ID) {
      const { sourcePath: _omittedPath, sourceHostId: _omittedHost, ...rest } = member
      return rest
    }
    return member
  })
}

/** Preserves desktop-local disk member bindings when merging a remote endpoint's project response. */
export function preserveLocalDiskMembersAfterEndpointUpdate(
  existingMembers: Floor['members'],
  adoptedFloor: Floor
): Floor {
  if (!existingMembers || !adoptedFloor.members) {
    return adoptedFloor
  }
  const localById = new Map(
    existingMembers
      .filter((member) => member.sourceHostId === LOCAL_EXECUTION_HOST_ID && member.sourcePath)
      .map((member) => [member.id, member] as const)
  )
  if (localById.size === 0) {
    return adoptedFloor
  }
  return {
    ...adoptedFloor,
    members: adoptedFloor.members.map((member) => {
      if (member.sourceHostId || member.sourcePath) {
        return member
      }
      const localBinding = localById.get(member.id)
      return localBinding
        ? { ...member, sourcePath: localBinding.sourcePath, sourceHostId: LOCAL_EXECUTION_HOST_ID }
        : member
    })
  }
}

/** An endpoint's `project.list` and `projectHostSetup.list` answers as a client's projection. */
export function adoptEndpointFloorCatalog(
  target: RuntimeClientTarget,
  floors: readonly Floor[],
  setups: readonly FloorHostSetup[]
): ProjectHostSetupProjection {
  if (target.kind === 'local') {
    return {
      projects: normalizeFloorRows([...floors]),
      setups: normalizeFloorHostSetupRows([...setups])
    }
  }
  return {
    // Normalize projects too: independently updated hosts can send rows violating declared types.
    projects: normalizeFloorRows([...floors]).map((floor) => adoptEndpointFloor(target, floor)),
    setups: setups.map((setup) => adoptEndpointFloorHostSetup(target, setup))
  }
}
