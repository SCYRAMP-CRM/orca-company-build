import type { OrcaRuntimeService } from '../../../../../../orca-runtime'
import type { OrchestrationDb } from '../../../../../../orchestration/db/orchestration-db'
import type { OrchestrationEntryCaller } from '../../../../../../orchestration/addressing/orchestration-caller-identity'
import { requireRetainedWorkerTerminal } from '../../../../../../orchestration/db/worker-terminal/worker-terminal-transfer'
import { OrchestrationError } from '../../../../../../orchestration/orchestration-error'
import { requireWorkerAuthority } from './worker-placement-topology'

export function preparePairedTerminalReuse(
  runtime: OrcaRuntimeService,
  db: OrchestrationDb,
  caller: OrchestrationEntryCaller | undefined,
  dispatchId: string,
  handle: string | undefined,
  worktreeId: string | undefined
) {
  const changed = (beforeEffects = true) =>
    new OrchestrationError(
      'worker_identity_changed',
      'The approved PTY no longer matches the selected worker and lease.',
      { ...(beforeEffects ? { effectsApplied: false } : {}), dispatchId }
    )
  const dispatch = db.getDispatchContextById(dispatchId)
  const resource = db.getWorkerTerminalResourceByOwner(dispatchId)
  if (
    caller?.kind !== 'peer' ||
    dispatch?.run_id !== caller.peerRun.run_id ||
    !handle?.startsWith('term_') ||
    !worktreeId ||
    !resource?.pane_key ||
    !resource.process_incarnation ||
    !resource.host_scope ||
    resource.retained_reason === 'user_kept'
  ) {
    throw changed()
  }
  const selected = {
    resourceId: resource.id,
    ownerDispatchId: dispatchId,
    handle,
    paneKey: resource.pane_key,
    processIncarnation: resource.process_incarnation,
    hostScope: resource.host_scope
  }
  const assertProcess = (beforeEffects: boolean) => {
    const live = requireWorkerAuthority(runtime, handle)
    if (
      live.paneKey !== selected.paneKey ||
      live.processIncarnation !== selected.processIncarnation ||
      live.hostScope !== selected.hostScope
    ) {
      throw changed(beforeEffects)
    }
    return live
  }
  const assertRetained = () => {
    requireRetainedWorkerTerminal(db, selected, worktreeId)
    const latest = db.getLatestDispatchForTerminal(handle, selected.paneKey)
    if (!latest || latest.id !== dispatchId) {
      throw changed()
    }
    return assertProcess(true)
  }
  const assertTransferred = (nextDispatchId: string) => {
    const current = db.getWorkerTerminalResource(selected.resourceId)
    if (
      current?.owner_dispatch_id !== nextDispatchId ||
      current.ownership_state !== 'owned' ||
      current.retained_reason === 'user_kept' ||
      !['not_requested', 'retained'].includes(current.release_state)
    ) {
      throw changed(false)
    }
    assertProcess(false)
  }
  return { assertRetained, assertTransferred }
}

export function assertPairedReuseRoute(
  params: { reuseDispatch?: string; on?: string },
  caller: OrchestrationEntryCaller | undefined
): void {
  // An older attachment route must not apply a reuse intended for a server-owned Run.
  if (params.reuseDispatch && (params.on || caller?.kind !== 'peer')) {
    throw new OrchestrationError(
      'incompatible_runtime',
      'This terminal reuse requires a paired server that owns the worker and supports scoped reuse. No effects were applied.',
      { effectsApplied: false }
    )
  }
}
