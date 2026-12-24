import type {
  Floor,
  FloorHostSetup,
  FloorHostSetupCreateResult,
  FloorHostSetupDeleteResult,
  FloorHostSetupResult,
  FloorHostSetupUpdateResult
} from '../../shared/project/project-types'

export function formatFloorList(result: { projects: Floor[] }): string {
  if (result.projects.length === 0) {
    return 'No floors found.'
  }
  return result.projects
    .map((floor) => {
      const identity = floor.providerIdentity
        ? `${floor.providerIdentity.provider}:${floor.providerIdentity.owner}/${floor.providerIdentity.repo}`
        : 'no-provider'
      return `${floor.id}  ${floor.displayName}  ${identity}`
    })
    .join('\n')
}

export function formatFloorHostSetupList(result: { setups: FloorHostSetup[] }): string {
  if (result.setups.length === 0) {
    return 'No floor host setups found.'
  }
  return result.setups
    .map(
      (setup) =>
        `${setup.id}  project:${setup.projectId}  host:${setup.hostId}  ${setup.setupState}  ${setup.path}`
    )
    .join('\n')
}

export function formatFloorHostSetupResult(result: { result: FloorHostSetupResult }): string {
  const { project, setup, repo } = result.result
  return formatFloorHostSetupResultFields(project, setup, repo.id)
}

export function formatFloorHostSetupCreateResult(result: {
  result: FloorHostSetupCreateResult
}): string {
  const { project, setup } = result.result
  return formatFloorHostSetupResultFields(project, setup, undefined)
}

export function formatFloorHostSetupUpdateResult(result: {
  result: FloorHostSetupUpdateResult
}): string {
  const { project, setup, repo } = result.result
  return formatFloorHostSetupResultFields(project, setup, repo?.id)
}

export function formatFloorHostSetupDeleteResult(result: {
  result: FloorHostSetupDeleteResult
}): string {
  const { project, setup, repo } = result.result
  return [`deleted: ${setup.id}`, formatFloorHostSetupResultFields(project, setup, repo?.id)].join(
    '\n'
  )
}

function formatFloorHostSetupResultFields(
  floor: Floor,
  setup: FloorHostSetup,
  repoId: string | undefined
): string {
  return [
    `projectId: ${floor.id}`,
    `project: ${floor.displayName}`,
    `setupId: ${setup.id}`,
    `hostId: ${setup.hostId}`,
    `path: ${setup.path}`,
    `state: ${setup.setupState}`,
    `method: ${setup.setupMethod}`,
    `repoId: ${repoId ?? 'none'}`
  ].join('\n')
}
