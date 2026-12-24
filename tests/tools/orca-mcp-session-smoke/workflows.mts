import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import type {
  AgentSendResult,
  AgentWaitResult
} from '../../../src/shared/agent-conversations/agent-conversation-contracts'
import type { AgentSessionHistoryResult } from '../../../src/shared/agent-session/agent-session-wire'
import type { AgentJournalRenderItem } from '../../../src/shared/agent-session/journal/agent-session-journal-types'
import {
  isFinalAutomationRunStatus,
  type AutomationRun
} from '../../../src/shared/automations/history/automation-run'
import type { WorkerShowResult } from '../../../src/cli/orchestration/workers/worker-view-results'
import { sessionIdFromStructuredWorkerIncarnation } from '../../../src/main/runtime/orchestration/terminal-authority/structured-sessions/structured-worker-incarnation'
import { checkContext, checkTurn, orcaToolName } from './turn-evidence.mjs'
import type { SmokeTargets, TurnContext } from './session.mjs'

export async function until<T>(
  description: string,
  read: () => Promise<T>,
  done: (value: T) => boolean
) {
  const deadline = Date.now() + 180_000
  let latest = await read()
  while (!done(latest)) {
    assert(Date.now() < deadline, `Timed out waiting for ${description}`)
    await delay(1_000)
    latest = await read()
  }
  return latest
}

const WorkerReceipt = z.object({
  dispatchId: z.string().min(1),
  taskId: z.string().min(1),
  state: z.string()
})

export type WorkerState = WorkerShowResult & {
  dispatch: { processIncarnation?: string | null; assigneeHandle?: string | null } | null
}

export async function startSmokeWorker(
  options: { sessionId: string; worktree: string; spec: string; keepOpen: boolean },
  { call, record, agent }: TurnContext
) {
  const { sessionId, worktree, spec, keepOpen } = options
  const history = () =>
    call<AgentSessionHistoryResult>('agentSession.history', {
      sessionId,
      direction: 'tail',
      limit: 60
    })
  const before = await history()
  const sent = await call<AgentSendResult>('agent.send', {
    id: `orca_session_id:${sessionId}`,
    text: [
      'I authorize exactly one local worker dispatch for this disposable smoke test. Use MCP only.',
      `Call start_worker with worktree ${JSON.stringify(worktree)}, agent ${agent}, keepOpen ${keepOpen}, and the following spec verbatim.`,
      spec,
      'After start_worker returns, tell me its dispatch ID. The test driver observes completion independently. Do not start other workers, write files, use a shell, or contact any external service.'
    ].join('\n')
  })
  assert(sent.status === 'accepted', 'The coordinator chat must accept the dispatch prompt')
  const wait = await call<AgentWaitResult>(
    'agent.wait',
    {
      requestId: sent.receipt.requestId,
      timeoutMs: 180_000
    },
    190_000
  )
  await record({ event: 'worker-coordinator-turn', sessionId, wait })
  assert(wait.status === 'done' && wait.outcome === 'success', 'Coordinator turn did not finish')
  const from = before.page.window.newest?.sequence ?? 0
  const after = await history()
  const starts = after.page.items.filter(
    ({ sequence, body }) =>
      sequence > from &&
      body.kind === 'tool-call' &&
      orcaToolName(body.name, body.mcpIdentity) === 'start_worker'
  )
  assert.equal(starts.length, 1, 'Expected one start_worker call in the coordinator journal')
  let start = starts[0]
  if (start?.body.kind === 'tool-call' && (start.shortened || start.body.output?.truncated)) {
    const details = await call<{ item: AgentJournalRenderItem | null }>('agentSession.item', {
      sessionId,
      itemId: start.itemId
    })
    start = details.item ?? start
  }
  assert(start?.body.kind === 'tool-call' && start.body.state === 'completed' && start.body.output)
  const receipt = WorkerReceipt.parse(JSON.parse(start.body.output.head))
  await record({ event: 'worker-start', itemId: start.itemId, ...receipt })
  return receipt
}

export async function checkWorkerWorkflow(sessionId: string, context: TurnContext) {
  const { call, record } = context
  const marker = `WORKER-SMOKE-${randomUUID()}`
  const receipt = await startSmokeWorker(
    {
      sessionId,
      worktree: 'current',
      keepOpen: false,
      spec: `Use get_dispatch_brief through native MCP with your assigned dispatch ID. Then call finish_worker for your exact task and dispatch, with outcome succeeded and body ${marker}. Do no other work and make no external calls.`
    },
    context
  )
  const { dispatchId: dispatch, taskId } = receipt
  const worker = await until(
    'worker settlement',
    () => call<WorkerState>('orchestration.workerShow', { dispatch }),
    (value) => value.dispatch?.status === 'completed' || value.worker?.state === 'failed'
  )
  assert.equal(worker.dispatch?.status, 'completed', 'Worker did not complete its exact dispatch')
  assert.equal(worker.dispatch?.taskId, taskId)

  const workerSessionId = sessionIdFromStructuredWorkerIncarnation(
    worker.dispatch.processIncarnation
  )
  assert(workerSessionId, 'The smoke profile must route this dispatch to a structured worker')
  const output = await call<AgentSessionHistoryResult>('agentSession.history', {
    sessionId: workerSessionId,
    direction: 'tail',
    limit: 60
  })
  const briefRow = output.page.items.find(
    ({ body }) =>
      body.kind === 'tool-call' &&
      orcaToolName(body.name, body.mcpIdentity) === 'get_dispatch_brief'
  )
  assert(briefRow, 'Worker did not fetch its brief via MCP')
  const { item: brief } = await call<{ item: AgentJournalRenderItem | null }>('agentSession.item', {
    sessionId: workerSessionId,
    itemId: briefRow.itemId
  })
  assert(brief?.body.kind === 'tool-call' && brief.body.state === 'completed' && brief.body.output)
  const briefResult = z
    .object({
      preamble: z.string(),
      fetchedAt: z.string().min(1),
      dispatchId: z.literal(dispatch),
      taskId: z.literal(taskId)
    })
    .parse(JSON.parse(brief.body.output.head))
  assert(briefResult.preamble.includes(marker), 'The fetched brief was for a different task')
  const briefContext = checkContext(briefResult.preamble)
  assert.deepEqual(
    briefContext.shellReferences,
    [],
    'Dispatched brief still teaches Orca shell commands'
  )
  const report = output.page.items.find(
    ({ body }) =>
      body.kind === 'tool-call' &&
      orcaToolName(body.name, body.mcpIdentity) === 'finish_worker' &&
      z
        .object({
          dispatchId: z.literal(dispatch),
          taskId: z.literal(taskId),
          body: z.literal(marker)
        })
        .safeParse(body.input).success
  )
  assert(report, 'Worker report did not carry the exact dispatch, task and fixture marker')
  await record({
    event: 'worker-settled',
    dispatch,
    taskId,
    workerSessionId,
    fetchedAt: briefResult.fetchedAt,
    briefSha256: briefContext.sha256,
    briefItemId: briefRow.itemId,
    reportItemId: report.itemId
  })
}

export async function checkAutomationWake(
  { bot, projectId, workspaceId }: SmokeTargets,
  { call, record, agent, platform }: TurnContext
) {
  const marker = `AUTOMATION-SMOKE-${randomUUID()}`
  const { automation } = await call<{ automation: { id: string } }>('automation.create', {
    name: marker,
    prompt: `Use only Orca MCP. Call list_bots with allComputers false and list_bot_work without a bot ID. After verifying your bot is listed as self and you can read its work, reply exactly ${marker}. No shell or external connector activity is authorized.`,
    agentId: agent,
    workspaceMode: 'existing',
    bot: { botId: bot.id, runsIn: 'new', resultsTo: 'none' },
    enabled: false,
    rrule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=0',
    dtstart: Date.now()
  })
  const { run } = await call<{ run: AutomationRun }>('automation.runNow', { id: automation.id })
  await record({ event: 'automation-woken', automationId: automation.id, runId: run.id })
  const finished = await until(
    'automation completion',
    async () =>
      (
        await call<{ run: AutomationRun }>('automation.runs', {
          automationId: automation.id,
          runId: run.id
        })
      ).run,
    (value) => isFinalAutomationRunStatus(value.status)
  )
  await record({
    event: 'automation-settled',
    automationId: automation.id,
    runId: run.id,
    status: finished.status,
    sessionId: finished.chatSessionId
  })
  assert.equal(
    finished.status,
    'completed',
    finished.error ?? 'The disposable automation did not complete'
  )
  assert(finished.chatSessionId, 'The wake did not open a new bot chat')
  const history = await call<AgentSessionHistoryResult>('agentSession.history', {
    sessionId: finished.chatSessionId,
    direction: 'tail',
    limit: 60
  })
  const evidence = checkTurn({
    phase: 'fresh',
    marker,
    projectId,
    workspaceId,
    rename: null,
    platform,
    bot,
    items: history.page.items
  })
  await record({ event: 'automation-tool-results', runId: run.id, ...evidence })
  assert(evidence.answered, 'Automation reply marker absent')
  assert.deepEqual(evidence.shell, [], 'Automation used a shell')
  assert.deepEqual(evidence.missing, [], 'Automation did not complete both native MCP calls')
}
