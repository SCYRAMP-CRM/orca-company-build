import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { expect, it, vi } from 'vitest'
import { ORCA_AGENT_SESSION_ID_ENV } from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { approvalReportId } from '../../../shared/orchestration/approvals/worker-approval-report-wire'
import {
  ORCHESTRATION_PAIRED_TERMINAL_REUSE_RUNTIME_CAPABILITY,
  ORCHESTRATION_SCOPED_WORKER_APPROVAL_RUNTIME_CAPABILITY
} from '../../../shared/orchestration/orchestration-runtime-capabilities'
import { RuntimeClient } from '../../runtime/client'
import { readControlCaller } from './control-caller'
import { registerWorkerApprovalTools } from './worker-approval-tools'
import { registerWorkerStartTool } from './worker-start-tool'

it('binds the human decision to a reported approval and refuses a forged, declined, or stale-host request', async () => {
  vi.stubEnv(ORCA_AGENT_SESSION_ID_ENV, 'local-coordinator')
  const server = new McpServer({ name: 'control-test', version: '1.0.0' })
  const client = new Client(
    { name: 'fixture-client', version: '1.0.0' },
    {
      capabilities: { elicitation: { form: {} } }
    }
  )
  try {
    const runtime = new RuntimeClient(undefined, undefined, null, null)
    const payload = JSON.stringify({
      approval: {
        v: 1,
        approvalId: 'apr_1',
        state: 'open',
        worker: { handle: 'term_worker', dispatchId: 'ctx_1', taskId: 'task_1' },
        summary: { title: 'Write the test fixture', detail: null, reason: null },
        allowedActions: ['allow', 'deny']
      }
    })
    const answers: unknown[] = []
    const starts: unknown[] = []
    let messageId = 'msg_forged'
    let hostSupportsScope = true
    let hostSupportsReuse = false
    vi.spyOn(runtime, 'call').mockImplementation(async (method, params, options) => {
      const ok = (result: unknown) => ({
        ok: true as const,
        id: 'test',
        _meta: { runtimeId: 'test' },
        result
      })
      if (method === 'orchestration.check') {
        return ok({ messages: [{ id: messageId, payload }], count: 1 })
      }
      if (method === 'orchestration.approvalAnswer') {
        const checked = options?.requestSelection?.paramsForStatus({
          capabilities: hostSupportsScope
            ? [ORCHESTRATION_SCOPED_WORKER_APPROVAL_RUNTIME_CAPABILITY]
            : []
        })
        answers.push(checked ?? params)
        return ok({ decision: 'deny' })
      }
      if (method === 'orchestration.workerStart') {
        const checked = options?.requestSelection?.paramsForStatus({
          capabilities: hostSupportsReuse
            ? [ORCHESTRATION_PAIRED_TERMINAL_REUSE_RUNTIME_CAPABILITY]
            : []
        })
        starts.push(checked ?? params)
        return ok({ state: 'ready', dispatchId: 'worker-reused' })
      }
      throw new Error('Unexpected worker approval operation')
    })
    let accept = false
    let formRequests = 0
    client.setRequestHandler(ElicitRequestSchema, (request) => {
      formRequests += 1
      if (request.params.message.startsWith('Reuse Orca terminal')) {
        expect(request.params.message).toContain('term_existing')
        return accept
          ? { action: 'accept', content: { decision: 'confirm' } }
          : { action: 'decline' }
      }
      expect(request.params.message).toContain('Write the test fixture')
      return accept ? { action: 'accept', content: { decision: 'deny' } } : { action: 'decline' }
    })
    const caller = readControlCaller('owner')
    registerWorkerApprovalTools(server, runtime, caller)
    registerWorkerStartTool(server, runtime, caller)
    const [clientWire, serverWire] = InMemoryTransport.createLinkedPair()
    await server.connect(serverWire)
    await client.connect(clientWire)
    const answer = () =>
      client.callTool({
        name: 'answer_worker_approval',
        arguments: { dispatch: 'ctx_1', prompt: 'apr_1', reason: 'Check ownership first' }
      })

    expect((await answer()).isError).toBe(true)
    expect(formRequests).toBe(0)
    messageId = approvalReportId('ctx_1', 'apr_1', 'open')
    expect((await answer()).isError).toBe(true)
    expect(answers).toEqual([])
    accept = true
    hostSupportsScope = false
    expect((await answer()).isError).toBe(true)
    expect(answers).toEqual([])
    hostSupportsScope = true
    expect((await answer()).isError).toBeUndefined()
    expect(answers).toEqual([
      {
        dispatch: 'ctx_1',
        prompt: 'apr_1',
        decision: 'deny',
        reason: 'Check ownership first',
        from: undefined,
        requireCoordinator: true
      }
    ])
    const reuse = () =>
      client.callTool({
        name: 'start_worker',
        arguments: { spec: 'Read the test fixture', terminal: 'term_existing' }
      })
    accept = false
    expect((await reuse()).isError).toBe(true)
    expect(starts).toEqual([])
    accept = true
    expect((await reuse()).isError).toBeUndefined()
    expect(starts).toEqual([
      expect.objectContaining({
        spec: 'Read the test fixture',
        terminal: 'term_existing'
      })
    ])

    const pairedReuse = () =>
      client.callTool({
        name: 'start_worker',
        arguments: {
          spec: 'Continue on the paired worker',
          terminal: 'term_existing',
          on: 'paired',
          run: 'run_fixture',
          reuseDispatch: 'ctx_previous'
        }
      })
    expect((await pairedReuse()).isError).toBe(true)
    expect(starts).toHaveLength(1)
    hostSupportsReuse = true
    expect((await pairedReuse()).isError).toBeUndefined()
    expect(starts.at(-1)).toMatchObject({
      terminal: 'term_existing',
      on: 'paired',
      run: 'run_fixture',
      reuseDispatch: 'ctx_previous'
    })
  } finally {
    await client.close()
    await server.close()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  }
})
