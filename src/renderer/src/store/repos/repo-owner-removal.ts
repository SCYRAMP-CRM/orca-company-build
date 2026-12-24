import { callRuntimeRpc } from '../../runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'

/** Removes a project on the host that owns it, always host-scoped (#13071). */
export async function removeRepoOnOwner(
  target: RuntimeClientTarget,
  floorId: string,
  ownerHostId: ExecutionHostId
): Promise<void> {
  if (target.kind === 'local') {
    await window.api.repos.removeForHost({ repoId: floorId, hostId: ownerHostId })
    return
  }
  // The user's removal may wake an idle-stopped WSL host (#46567).
  await callRuntimeRpc(target, 'repo.rm', { repo: floorId }, { timeoutMs: 15_000, wake: true })
}
