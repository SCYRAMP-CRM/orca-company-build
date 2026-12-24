import { expect, it, vi } from 'vitest'
import {
  ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY,
  ORCHESTRATION_PAIRED_TERMINAL_REUSE_RUNTIME_CAPABILITY,
  ORCHESTRATION_REMOTE_OWNED_WORKERS_RUNTIME_CAPABILITY
} from '../../../../../shared/orchestration/orchestration-runtime-capabilities'
import { WorkerStartParams } from '../../../../../shared/rpc-contract/orchestration/orchestration-worker-start-params'
import { peerCoordinatorCaller } from '../../addressing/orchestration-caller-identity'
import { getRemoteDispatch } from '../../db/remote-owned/remote-dispatch-records'
import { importRemoteOwnedItem } from '../../db/remote-owned/remote-owned-import'
import { remoteServerPin } from '../../db/remote-owned/remote-run-links'
import { eraseRpcMethods, isStreamingMethod } from '../../../rpc/core'
import { ORCHESTRATION_WORKER_START_METHODS } from '../../../rpc/methods/orchestration/worker/worker-start-method'
import {
  createWorkerReleaseFixture,
  isStartReceipt
} from '../../../rpc/methods/orchestration/worker/release/worker-release.test-fixture'
import type { OrchestrationWorkerServer } from '../environment-transport'
import { startRemoteOwnedWorker } from './remote-owned-start'

const SERVER: OrchestrationWorkerServer = {
  environmentId: 'paired-worker-host',
  name: 'paired-server',
  peerFingerprint: 'server-key',
  homePeerFingerprint: 'home-key',
  pairingRevision: 5
}

it('reuses a settled paired Run PTY only through its original pairing and while it still holds the same process', async () => {
  const home = createWorkerReleaseFixture()
  const target = createWorkerReleaseFixture()
  let server = SERVER
  let supportsReuse = true
  let expectedRuntime: string | undefined
  const [method] = eraseRpcMethods(ORCHESTRATION_WORKER_START_METHODS)
  if (!method || isStreamingMethod(method)) {
    throw new Error('Expected a typed worker start method')
  }
  try {
    vi.spyOn(home.runtime, 'ensureOrchestrationFederationRelay').mockImplementation(() => {})
    vi.spyOn(home.runtime, 'resolveOrchestrationWorkerServer').mockImplementation(
      async () => server
    )
    const forward = vi
      .spyOn(home.runtime, 'callOrchestrationWorkerServer')
      .mockImplementation(async (_selector, operation, payload, _deadline, envelope, options) => {
        if (operation === 'status.get') {
          return {
            runtimeId: 'target-boot',
            capabilities: [
              ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY,
              ORCHESTRATION_REMOTE_OWNED_WORKERS_RUNTIME_CAPABILITY,
              ...(supportsReuse ? [ORCHESTRATION_PAIRED_TERMINAL_REUSE_RUNTIME_CAPABILITY] : [])
            ]
          }
        }
        if (operation !== 'orchestration.workerStart' || !envelope?.orchestrationPeerRun) {
          throw new Error('Unexpected paired mutation')
        }
        expectedRuntime = options?.expectedRuntimeId
        const principal = peerCoordinatorCaller(
          target.db.admitPeerRun({
            peerFingerprint: SERVER.homePeerFingerprint!,
            peerRun: envelope.orchestrationPeerRun
          })
        )
        return method.handler(
          WorkerStartParams.parse({ ...Object(payload), from: principal.address }),
          {
            runtime: target.runtime,
            orchestrationCaller: principal
          }
        )
      })
    const start = (requestId: string, options: Record<string, unknown>) =>
      startRemoteOwnedWorker(
        home.runtime,
        WorkerStartParams.parse({
          on: SERVER.environmentId,
          from: 'term_coord',
          run: home.activeRunId,
          spec: 'Work on the fixture',
          ...options
        }),
        { runtime: home.runtime },
        requestId
      )
    const original = await start('attempt-1', { agent: 'codex', worktree: 'id:repo::worktree' })
    if (!isStartReceipt(original)) {
      throw new Error('Expected a worker receipt')
    }
    const prior = getRemoteDispatch(home.db, original.dispatchId)!
    const priorResource = target.db.getWorkerTerminalResourceByOwner(original.dispatchId)
    expect(priorResource?.terminal_handle).toBe('term_worker')
    expect(
      target.db.settleWorkerReport({
        taskId: prior.task_id,
        dispatchId: prior.dispatch_id,
        outcome: 'succeeded',
        result: 'Finished'
      }).action
    ).toBe('settled')
    const link = prior.conversation_id
    for (const item of target.db.listPendingFederationRelay(link, 'to_home')) {
      importRemoteOwnedItem(home.db, remoteServerPin(SERVER), {
        conversationId: link,
        sequence: item.sequence,
        messageId: item.message_id,
        kind: item.kind,
        payload: item.payload
      })
    }

    const reuse = { terminal: 'term_worker', reuseDispatch: prior.dispatch_id }
    const sends = () =>
      forward.mock.calls.filter((call) => call[1] === 'orchestration.workerStart').length
    server = { ...SERVER, pairingRevision: 6 }
    await expect(start('attempt-repaired', reuse)).rejects.toMatchObject({
      code: 'server_pairing_changed'
    })
    server = SERVER
    supportsReuse = false
    await expect(start('attempt-old', reuse)).rejects.toMatchObject({
      code: 'incompatible_runtime'
    })
    expect(sends()).toBe(1)
    supportsReuse = true
    target.goneAfterSettle()
    const lost = await start('attempt-gone', reuse).catch((error) => error)
    expect(lost).not.toMatchObject({ state: 'ready' })
    expect(target.runtime.sendTerminalAgentPrompt).toHaveBeenCalledTimes(1)
    target.terminalBack()

    const resumed = await start('attempt-2', reuse)
    if (!isStartReceipt(resumed)) {
      throw new Error('Expected a reuse receipt')
    }
    expect(resumed.state).toBe('ready')
    expect(expectedRuntime).toBe('target-boot')
    expect(target.runtime.createTerminal).toHaveBeenCalledTimes(1)
    expect(target.runtime.sendTerminalAgentPrompt).toHaveBeenCalledTimes(2)
    expect(target.db.getWorkerTerminalResourceByOwner(resumed.dispatchId)?.id).toBe(
      priorResource?.id
    )
  } finally {
    home.db.close()
    target.db.close()
    vi.restoreAllMocks()
  }
})
