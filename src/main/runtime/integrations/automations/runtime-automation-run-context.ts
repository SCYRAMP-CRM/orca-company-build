import type { AutomationDestination } from '../../../../shared/automations/ownership/automation-owner-precondition'
import {
  hostQualifiedRepoSelector,
  type RuntimeRepoSelector
} from '../../workspaces/catalog/runtime-repo-selector'
import {
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import type { Worktree } from '../../../../shared/worktree/types'
import type {
  Automation,
  AutomationCreateInput,
  AutomationUpdateInput,
  AutomationWorkspaceMode
} from '../../../../shared/automations/automation-definition'
import type { Repo } from '../../../../shared/repository/repo-types'
import { hasRuntimeAutomationUpdateValue } from './runtime-automation-update-value'

export function assertAutomationRunContextMatchesTarget(
  runContext:
    | RuntimeAutomationCreateInput['runContext']
    | RuntimeAutomationUpdateInput['runContext'],
  repo: Repo | null
): void {
  if (!runContext || !repo) {
    return
  }
  if (runContext.repoId !== repo.id || runContext.path !== repo.path) {
    throw new Error('Automation project does not match its run context.')
  }
}

export type RuntimeAutomationTargetResolvers = {
  showRepo: (selector: RuntimeRepoSelector) => Promise<Repo>
  showManagedWorktree: (
    selector: string,
    hostId?: ExecutionHostId
  ) => Promise<Pick<Worktree, 'id' | 'repoId' | 'path' | 'hostId'>>
}

export type RuntimeAutomationCreateInput = Omit<
  AutomationCreateInput,
  'projectId' | 'workspaceId' | 'workspaceMode' | 'timezone'
> & {
  repo?: string
  workspace?: string
  workspaceMode?: AutomationWorkspaceMode
  timezone?: string
  destination?: AutomationDestination
}

export type RuntimeAutomationUpdateInput = Omit<
  AutomationUpdateInput,
  'projectId' | 'workspaceId'
> & {
  repo?: string
  workspace?: string
}

export type RuntimeAutomationTargetInput = Pick<
  RuntimeAutomationCreateInput,
  'repo' | 'workspace' | 'workspaceMode' | 'runContext'
>

export async function assertUnmovedAutomationRunContext(
  resolvers: RuntimeAutomationTargetResolvers,
  current: Automation,
  updates: RuntimeAutomationUpdateInput,
  targetChanged: boolean
): Promise<void> {
  if (
    targetChanged ||
    !hasRuntimeAutomationUpdateValue(updates, 'runContext') ||
    !current.projectId
  ) {
    return
  }
  const host = parseExecutionHostId(updates.runContext?.hostId ?? current.runContext?.hostId)
  const repo = await resolvers.showRepo(
    hostQualifiedRepoSelector(
      `id:${current.projectId}`,
      host?.kind === 'runtime' ? 'local' : host?.id
    )
  )
  assertAutomationRunContextMatchesTarget(updates.runContext, repo)
}
