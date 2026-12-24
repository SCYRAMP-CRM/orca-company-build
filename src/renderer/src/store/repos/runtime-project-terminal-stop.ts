import { callRuntimeRpc } from '../../runtime/rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '../../runtime/rpc/targets/runtime-worktree-selector'

/**
 * Stops a project's shells on its runtime host ahead of `repo.rm`: the host resolves
 * `terminal.stop` through the project's workspace rows, which `repo.rm` deletes.
 */
export async function stopRuntimeFloorTerminalsBeforeRemoval(
  environmentId: string,
  floorId: string,
  worktreeIds: readonly string[]
): Promise<void> {
  const target = { kind: 'environment', environmentId } as const
  // Preflight shared repo resolver before stopping shells; refused/ambiguous removals must leave them running.
  const hostResolvesFloor = await callRuntimeRpc(
    target,
    'repo.show',
    { repo: floorId },
    // The user's removal: its first call may wake an idle-stopped WSL host (#46567).
    { timeoutMs: 15_000, wake: true }
  ).then(
    () => true,
    () => false
  )
  if (!hostResolvesFloor) {
    return
  }
  await Promise.allSettled(
    worktreeIds.map((worktreeId) =>
      callRuntimeRpc(
        target,
        'terminal.stop',
        { worktree: toRuntimeWorktreeSelector(worktreeId) },
        { timeoutMs: 15_000 }
      )
    )
  )
}
