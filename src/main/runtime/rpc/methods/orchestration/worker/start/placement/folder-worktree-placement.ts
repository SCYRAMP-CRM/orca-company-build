import { isFolderRepo } from '../../../../../../../../shared/repository/repo-kind'
import { workspaceForNewChatIn } from '../../../../../../workspaces/one-chat-per-workspace'
import type { OrcaRuntimeService } from '../../../../../../orca-runtime'
import { OrchestrationError } from '../../../../../../orchestration/orchestration-error'

export async function assertOrchestrationWorktreeCreationSupported(args: {
  runtime: OrcaRuntimeService
  repoSelector: string
  existingPlacement: string
}): Promise<void> {
  if (!isFolderRepo(await args.runtime.showRepo(args.repoSelector))) {
    return
  }
  throw new OrchestrationError(
    'invalid_argument',
    `Folder projects cannot create orchestration worktrees; use ${args.existingPlacement}.`
  )
}

/** The existing workspace a worker reuses, or none once a new worktree's repo can host one. */
export async function resolveExistingWorkerWorkspace(
  runtime: OrcaRuntimeService,
  creationTarget: { repoSelector: string } | undefined,
  existingWorktree: string
): Promise<Awaited<ReturnType<OrcaRuntimeService['showManagedTerminalWorkspace']>> | undefined> {
  if (!creationTarget) {
    return runtime.showManagedTerminalWorkspace(existingWorktree)
  }
  await assertOrchestrationWorktreeCreationSupported({
    runtime,
    repoSelector: creationTarget.repoSelector,
    existingPlacement: 'current or an exact existing folder workspace'
  })
  return undefined
}

/** The worker's workspace, or a new one of the same folder project when that one has a chat. */
export async function workerWorkspaceWithoutChat<T extends { id: string }>(
  runtime: OrcaRuntimeService,
  workspace: T | undefined,
  taskTitle: string | undefined
): Promise<T | Awaited<ReturnType<typeof resolveExistingWorkerWorkspace>>> {
  if (!workspace) {
    return workspace
  }
  const free = await workspaceForNewChatIn(runtime, workspace.id, taskTitle?.slice(0, 60))
  return free === workspace.id
    ? workspace
    : resolveExistingWorkerWorkspace(runtime, undefined, `id:${free}`)
}
