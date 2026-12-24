import {
  buildWorkspaceRunContext,
  type WorkspaceRunContext
} from '../../shared/work-items/task-source-context'
import type { FloorHostSetup } from '../../shared/project/project-types'
import type { CommandHandler } from '../dispatch/dispatch'
import { getPresentStringFlag } from '../arguments/flags'
import { RuntimeClientError } from '../runtime/connection/types'
import { getOptionalWorktreeSelector } from '../workspace-selection/workspace-selector'
import {
  assertWorkspaceTargetFlagsCompatible,
  hasWorkspaceFloorTarget,
  resolveFloorCreateTarget
} from '../workspaces/worktree-project-target'

/** The target an automation's flags name; empty when none does. */
export async function getExplicitTarget(
  flags: Map<string, string | boolean>,
  cwd: string,
  client: Parameters<CommandHandler>[0]['client']
): Promise<{ repo?: string; workspace?: string; runContext?: WorkspaceRunContext }> {
  assertWorkspaceTargetFlagsCompatible(flags)
  // A present-but-empty --repo/--workspace (an unset variable) must fail, not silently retarget the caller's workspace.
  const repo = getPresentStringFlag(flags, 'repo')
  const workspaceFlag = getPresentStringFlag(flags, 'workspace')
  if (repo && workspaceFlag) {
    throw new RuntimeClientError('invalid_argument', 'Use either --repo or --workspace, not both.')
  }
  if (hasWorkspaceFloorTarget(flags) && workspaceFlag) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Use either --workspace or floor target flags, not both.'
    )
  }
  const floorTarget = await resolveFloorCreateTarget(flags, client)
  if (floorTarget) {
    return {
      repo: floorTarget.repoSelector,
      runContext: buildAutomationRunContextFromSetup(floorTarget.setup)
    }
  }
  const workspace = await getOptionalWorktreeSelector(flags, 'workspace', cwd, client)
  return { repo, workspace }
}

function buildAutomationRunContextFromSetup(setup: FloorHostSetup): WorkspaceRunContext {
  const runContext = buildWorkspaceRunContext({
    projectId: setup.projectId,
    hostId: setup.hostId,
    projectHostSetupId: setup.id,
    repoId: setup.repoId,
    path: setup.path
  })
  if (!runContext) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Floor host setup is missing automation run context fields: ${setup.id}`
    )
  }
  return runContext
}
