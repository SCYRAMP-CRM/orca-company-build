import type { OrchestrationDb } from '../../runtime/orchestration/db/orchestration-db'

export type TerminalWorkerControlAuthority = {
  botId: string
  claim(): { signal: AbortSignal; release: () => void } | null
}

const active = new WeakMap<OrchestrationDb, Map<string, AbortController>>()
const pending = new WeakMap<OrchestrationDb, Set<string>>()

function dispatchLive(db: OrchestrationDb, id: string): boolean {
  try {
    const dispatch = db.getDispatchContextById(id)
    return (
      !!dispatch &&
      dispatch.capability_revoked_at === null &&
      (dispatch.status === 'pending' || dispatch.status === 'dispatched')
    )
  } catch {
    return false
  }
}

export function terminalWorkerControlAuthority(
  db: OrchestrationDb,
  dispatchId: string,
  botId: string
): TerminalWorkerControlAuthority {
  return {
    botId,
    claim() {
      const byDispatch = active.get(db) ?? new Map<string, AbortController>()
      if (byDispatch.has(dispatchId) || !dispatchLive(db, dispatchId)) {
        return null
      }
      const controller = new AbortController()
      byDispatch.set(dispatchId, controller)
      active.set(db, byDispatch)
      const unwatch = db.onClose(() => controller.abort())
      const release = () => {
        unwatch()
        if (byDispatch.get(dispatchId) === controller) {
          byDispatch.delete(dispatchId)
        }
        controller.abort()
      }
      controller.signal.addEventListener('abort', release, { once: true })
      return { signal: controller.signal, release }
    }
  }
}

/** Read after the status-changing transaction, since it can still roll back inside a trigger. */
export function noteTerminalWorkerControlDispatch(db: OrchestrationDb, id: string | null): void {
  const byDispatch = active.get(db)
  if (!byDispatch?.size || (id !== null && !byDispatch.has(id))) {
    return
  }
  const batch = pending.get(db) ?? new Set<string>()
  if (batch.size === 0) {
    pending.set(db, batch)
    queueMicrotask(() => {
      pending.delete(db)
      for (const dispatchId of batch) {
        const controller = byDispatch.get(dispatchId)
        if (controller && !dispatchLive(db, dispatchId)) {
          controller.abort()
        }
      }
    })
  }
  if (id === null) {
    for (const dispatchId of byDispatch.keys()) {
      batch.add(dispatchId)
    }
  } else {
    batch.add(id)
  }
}
