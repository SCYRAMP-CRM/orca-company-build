import type { LocalhostWorktreeLabelRoute } from '../../../../shared/workspace/ports/localhost-worktree-labels'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type { Floor } from '../../../../shared/project/project-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { WorkspacePort } from '../../../../shared/workspace/ports/workspace-ports'
import { browserUrlForPort } from './workspace-port-urls'

export function localhostWorktreeLabelRouteForPort({
  port,
  repo,
  project,
  settings
}: {
  port: WorkspacePort
  repo: Repo | null | undefined
  project?: Floor | null
  settings: Pick<GlobalSettings, 'localhostWorktreeLabelsEnabled'> | null | undefined
}): LocalhostWorktreeLabelRoute | null {
  if (settings?.localhostWorktreeLabelsEnabled !== true || port.kind !== 'workspace' || !repo) {
    return null
  }
  const floorSource = project ?? repo
  return {
    targetUrl: browserUrlForPort(port),
    projectName: floorSource.displayName,
    worktreeName: port.owner.displayName,
    // Pass owner.path like terminal/runtime builders or getLocalhostWorktreeHostLabel derives a different slug.
    worktreePath: port.owner.path,
    repoId: repo.id,
    worktreeId: port.owner.worktreeId
  }
}
