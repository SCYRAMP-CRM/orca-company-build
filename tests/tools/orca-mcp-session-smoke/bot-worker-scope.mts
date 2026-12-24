import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { WorkerListResult } from '../../../src/cli/orchestration/workers/worker-view-results'
import type { AgentSessionHistoryResult } from '../../../src/shared/agent-session/agent-session-wire'
import { sessionIdFromStructuredWorkerIncarnation } from '../../../src/main/runtime/orchestration/terminal-authority/structured-sessions/structured-worker-incarnation'
import {
  assertLiveBotCatalog,
  mcpStatusFor,
  runTurn,
  type Chat,
  type SmokeTargets,
  type TurnContext
} from './session.mjs'
import { carrierLocators, proveScopedCall, type Scope } from './worker-carrier-probe.mjs'
import { checkTurn } from './turn-evidence.mjs'
import { startSmokeWorker, until, type WorkerState } from './workflows.mjs'

export async function checkOutOfHomeBotWorker(
  options: {
    botChat: Chat
    ownerChat: Chat
    controlCli: string
    controlCliEntry?: string
    freshOnly: boolean
    priorDispatch?: string
    profile: string
    targets: SmokeTargets
  },
  context: TurnContext
) {
  const {
    botChat,
    ownerChat,
    controlCli,
    controlCliEntry,
    freshOnly,
    priorDispatch,
    profile,
    targets
  } = options
  const { call, record, agent, platform } = context
  assert.equal(agent, 'codex', 'The live catalog assertion uses the Codex app-server')
  assert.notEqual(
    botChat.workspaceId,
    targets.workspaceId,
    'Worker target must be outside the bot home'
  )
  await assertLiveBotCatalog(context, botChat.sessionId, 'coordinator-ready')

  const marker = `BOT-WORKER-SMOKE-${randomUUID()}`
  const dispatches = async () => {
    const result = await call<WorkerListResult>('orchestration.workerList', {
      limit: 100,
      paginate: true
    })
    assert(!result.page?.hasMore, 'Use a fixture profile with a bounded Dispatch history')
    return result.workers.map(({ dispatchId }) => dispatchId)
  }
  const beforeDispatch = new Set(await dispatches())
  assert.deepEqual(
    [...beforeDispatch],
    priorDispatch ? [priorDispatch] : [],
    'Unexpected existing Dispatch inventory'
  )
  if (priorDispatch) {
    const prior = await call<WorkerState>('orchestration.workerShow', { dispatch: priorDispatch })
    assert.equal(
      prior.dispatch?.status,
      'failed',
      'Only the prior failed fixture Dispatch may be retained'
    )
  }
  const beforeStart = new Set(await carrierLocators(profile))
  const receipt = await startSmokeWorker(
    {
      sessionId: botChat.sessionId,
      worktree: `id:${targets.workspaceId}`,
      keepOpen: true,
      spec: [
        'Use only native Orca MCP. Call list_bots with allComputers false and list_bot_work without a bot ID.',
        `After verifying the fixture bot is listed as self and you can read its work, reply exactly ${marker}.`,
        'Leave this dispatch open for the resume verification. Do no other work, delegate nothing, and make no shell or external calls.'
      ].join('\n')
    },
    context
  )
  const worker = await until(
    'structured bot worker placement',
    () => call<WorkerState>('orchestration.workerShow', { dispatch: receipt.dispatchId }),
    (value) => Boolean(value.dispatch?.processIncarnation) || value.worker?.state === 'failed'
  )
  assert.equal(worker.dispatch?.taskId, receipt.taskId)
  assert.equal(
    worker.worker?.worktreeId,
    targets.workspaceId,
    'The dispatch did not run in the selected workspace'
  )
  const sessionId = sessionIdFromStructuredWorkerIncarnation(worker.dispatch?.processIncarnation)
  const terminalHandle = worker.dispatch?.assigneeHandle
  assert(sessionId && terminalHandle, 'Expected a structured worker with a live dispatch identity')
  const scope: Scope = {
    profile,
    executable: controlCli,
    sessionId,
    terminalHandle,
    botName: targets.bot.name,
    ...(controlCliEntry ? { entry: controlCliEntry } : {})
  }
  const evidence = (history: AgentSessionHistoryResult) =>
    checkTurn({
      phase: 'fresh',
      marker,
      ...targets,
      rename: null,
      platform,
      items: history.page.items
    })
  const fresh = await until(
    'fresh scoped worker turn',
    () =>
      call<AgentSessionHistoryResult>('agentSession.history', {
        sessionId,
        direction: 'tail',
        limit: 60
      }),
    (history) => evidence(history).answered
  )
  const freshEvidence = evidence(fresh)
  await record({
    event: 'bot-worker-fresh-turn',
    sessionId,
    dispatchId: receipt.dispatchId,
    workspaceId: targets.workspaceId,
    providerSessionId: fresh.providerSession?.id,
    ...freshEvidence
  })
  assert.deepEqual(freshEvidence.missing, [], 'Fresh worker must complete both bot reads')
  assert.deepEqual(freshEvidence.shell, [], 'Fresh worker used a shell')
  assert(fresh.providerSession?.id, 'Expected a saved worker conversation')

  const freshCatalog = await assertLiveBotCatalog(context, sessionId, 'fresh')
  if (freshOnly) {
    assert.deepEqual(
      (await dispatches()).filter((id) => !beforeDispatch.has(id)),
      [receipt.dispatchId],
      'Expected exactly one new Dispatch'
    )
    await record({
      event: 'bot-worker-fresh-only-passed',
      dispatchId: receipt.dispatchId,
      sessionId
    })
    return
  }
  const beforeResume = new Set(await carrierLocators(profile))
  await proveScopedCall('fresh', scope, beforeStart, freshCatalog, context, async () => {
    const stopped = await call<{ ok: boolean }>('agentSession.close', { sessionId })
    assert(stopped.ok, 'The worker chat did not close')
    const stoppedCatalog = await mcpStatusFor(call, sessionId, true)
    assert(
      stoppedCatalog.status !== 'ok' ||
        stoppedCatalog.servers.every(
          ({ name, toolNames }) => name !== 'orca-control' || !toolNames
        ),
      'The closed worker still has a live provider catalog'
    )
  })
  await runTurn(
    {
      surface: 'bot-worker',
      sessionId,
      workspaceId: targets.workspaceId,
      providerSessionId: fresh.providerSession.id
    },
    targets,
    'resumed',
    context
  )
  const resumedCatalog = await assertLiveBotCatalog(context, sessionId, 'resumed')
  const resumedWorker = await call<WorkerState>('orchestration.workerShow', {
    dispatch: receipt.dispatchId
  })
  const resumedHandle = resumedWorker.dispatch?.assigneeHandle
  assert(resumedHandle, 'The resumed worker lost its dispatch identity')
  assert.equal(
    sessionIdFromStructuredWorkerIncarnation(resumedWorker.dispatch?.processIncarnation),
    sessionId
  )
  await proveScopedCall(
    'resumed',
    { ...scope, terminalHandle: resumedHandle },
    beforeResume,
    resumedCatalog,
    context
  )

  assert.equal(ownerChat.workspaceId, targets.workspaceId)
  await runTurn(ownerChat, targets, 'resumed', context, true)
  assert.deepEqual(
    (await dispatches()).filter((id) => !beforeDispatch.has(id)),
    [receipt.dispatchId],
    'Exactly the authorized Dispatch must exist after the denied requests'
  )
  await record({
    event: 'bot-worker-owner-positive',
    sessionId: ownerChat.sessionId,
    workspaceId: targets.workspaceId
  })
}
