import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from '../../../../orca-runtime'
import { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import '../../../../orchestration/db/contract-constants'
import '../../../../orchestration/db/messages/mailbox-routing-page'
import '../../../../orchestration/db/dispatch-row-writer'
import '../../../../orchestration/db/attempt-outcome-projection'
import { ORCHESTRATION_METHODS } from '../orchestration'
import { eraseRpcMethods, isStreamingMethod, type RpcContext } from '../../../core'
import { COORDINATOR_PANE_KEY } from '../rpc-test-harness'
import type { TerminalAgent } from '../../../../../../shared/agent-status/identity/terminal-agent'
import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'

const WORKER_HANDLE = 'term_worker'
const WORKER_PTY_ID = 'pty_worker'
const WORKER_TAB_ID = 'tab_worker'
const WORKER_LEAF_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const WORKER_PANE_KEY = `${WORKER_TAB_ID}:${WORKER_LEAF_ID}`
const WORKTREE_ID = 'repo_1::/tmp/wt'

class TestRuntime extends OrcaRuntimeService {
  setPtyAgents(
    ptyId: string,
    agents: { foregroundAgent?: TerminalAgent | null; launchAgent?: TuiAgent | null }
  ): void {
    const pty = this.ptysById.get(ptyId)
    if (!pty) {
      throw new Error(`Expected registered PTY ${ptyId}`)
    }
    if (agents.foregroundAgent !== undefined) {
      pty.foregroundAgent = agents.foregroundAgent
    }
    if (agents.launchAgent !== undefined) {
      pty.launchAgent = agents.launchAgent
    }
  }
}

function readDispatchReceipt(value: unknown): { injected: boolean; preamble: string } {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('injected' in value) ||
    typeof value.injected !== 'boolean' ||
    !('preamble' in value) ||
    typeof value.preamble !== 'string'
  ) {
    throw new Error('Expected orchestration.dispatch receipt with injected and preamble')
  }
  return { injected: value.injected, preamble: value.preamble }
}

function callDispatch(params: Record<string, unknown>, ctx: RpcContext): Promise<unknown> {
  const method = eraseRpcMethods(ORCHESTRATION_METHODS).find(
    (entry) => entry.name === 'orchestration.dispatch'
  )
  if (!method || isStreamingMethod(method)) {
    throw new Error('Expected orchestration.dispatch method')
  }
  const parsed = method.params ? method.params.parse(params) : params
  return Promise.resolve(method.handler(parsed, ctx))
}

describe('orchestration.dispatch native worker preamble', () => {
  const openDbs: OrchestrationDb[] = []

  afterEach(() => {
    vi.restoreAllMocks()
    while (openDbs.length > 0) {
      openDbs.pop()?.close()
    }
  })

  function createRuntimeFixture() {
    const db = new OrchestrationDb(':memory:')
    openDbs.push(db)
    const runtime = new TestRuntime(null)
    runtime.setOrchestrationDb(db)
    const activeRunId = db.createRun({
      objective: 'Test Run',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: COORDINATOR_PANE_KEY
    }).id
    vi.spyOn(runtime, 'getTerminalProcessIncarnation').mockImplementation((handle) =>
      handle.startsWith('term_') ? `runtime_test:${handle}:1` : null
    )
    return { db, runtime, ctx: { runtime } satisfies RpcContext, activeRunId }
  }

  function setupReusedTerminal(args: {
    foregroundProcess: string
    cachedLaunchAgent?: 'antigravity' | 'codex'
    cachedForegroundAgent?: 'antigravity' | 'codex'
    oscTitle?: string
  }) {
    const state = createRuntimeFixture()
    const { runtime } = state
    const getForegroundProcess = vi.fn(async () => args.foregroundProcess)
    runtime.setPtyController({
      write: vi.fn(),
      kill: vi.fn(),
      getForegroundProcess
    })
    runtime.registerPty(WORKER_PTY_ID, WORKTREE_ID, null, {
      tabId: WORKER_TAB_ID,
      leafId: WORKER_LEAF_ID,
      terminalHandle: WORKER_HANDLE,
      ...(args.cachedLaunchAgent ? { launchedAgent: args.cachedLaunchAgent, freshSpawn: true } : {})
    })
    if (args.cachedForegroundAgent) {
      runtime.setPtyAgents(WORKER_PTY_ID, { foregroundAgent: args.cachedForegroundAgent })
    }
    if (args.oscTitle) {
      runtime.onPtyData(WORKER_PTY_ID, `\x1b]0;${args.oscTitle}\x07`, 1)
    }
    vi.spyOn(runtime, 'getTerminalPaneKey').mockImplementation((handle) =>
      handle === 'term_coord'
        ? COORDINATOR_PANE_KEY
        : handle === WORKER_HANDLE
          ? WORKER_PANE_KEY
          : null
    )
    vi.spyOn(runtime, 'getLiveTerminalPaneKey').mockImplementation((handle) =>
      runtime.getTerminalPaneKey(handle)
    )
    const delivered: string[] = []
    vi.spyOn(runtime, 'sendTerminalAgentPrompt').mockImplementation(async (handle, prompt) => {
      delivered.push(prompt)
      return { handle, accepted: true, bytesWritten: prompt.length }
    })
    return { ...state, getForegroundProcess, delivered }
  }

  it('dispatches through the reused Antigravity terminal with one foreground read', async () => {
    const { db, ctx, activeRunId, getForegroundProcess, delivered } = setupReusedTerminal({
      foregroundProcess: 'agy'
    })
    const task = db.createTask({ spec: 'Reply with hello', runId: activeRunId })

    const receipt = readDispatchReceipt(
      await callDispatch(
        {
          task: task.id,
          to: WORKER_HANDLE,
          from: 'term_coord',
          inject: true,
          returnPreamble: true
        },
        ctx
      )
    )

    expect(receipt.injected).toBe(true)
    expect(getForegroundProcess).toHaveBeenCalledTimes(1)
    expect(delivered).toHaveLength(1)
    expect(receipt.preamble).toBe(delivered[0])
    expect(receipt.preamble).toContain('native Orca MCP tools')
    expect(receipt.preamble).not.toMatch(/orca(?:-dev|-ide)? orchestration |BypassSandbox/)
  })

  it('dispatches through live Codex with stale cached Antigravity fields and one foreground read', async () => {
    const { db, ctx, activeRunId, getForegroundProcess, delivered } = setupReusedTerminal({
      foregroundProcess: 'codex',
      cachedLaunchAgent: 'antigravity'
    })
    const task = db.createTask({ spec: 'Reply with hello', runId: activeRunId })

    const receipt = readDispatchReceipt(
      await callDispatch(
        {
          task: task.id,
          to: WORKER_HANDLE,
          from: 'term_coord',
          inject: true,
          returnPreamble: true
        },
        ctx
      )
    )

    expect(receipt.injected).toBe(true)
    expect(getForegroundProcess).toHaveBeenCalledTimes(1)
    expect(delivered).toHaveLength(1)
    expect(receipt.preamble).toBe(delivered[0])
    expect(receipt.preamble).not.toContain('BypassSandbox')
  })

  it('clears stale cached foregroundAgent when a fresh Antigravity spawn reuses a PTY that previously ran codex', () => {
    const { runtime } = createRuntimeFixture()
    runtime.registerPty(WORKER_PTY_ID, WORKTREE_ID, null, {
      tabId: WORKER_TAB_ID,
      leafId: WORKER_LEAF_ID,
      terminalHandle: WORKER_HANDLE
    })
    runtime.setPtyAgents(WORKER_PTY_ID, { foregroundAgent: 'codex' })
    expect(runtime.getTerminalOrchestrationCliTarget(WORKER_HANDLE).runsInAntigravity).toBe(false)

    runtime.registerPty(WORKER_PTY_ID, WORKTREE_ID, null, {
      tabId: WORKER_TAB_ID,
      leafId: WORKER_LEAF_ID,
      terminalHandle: WORKER_HANDLE,
      launchedAgent: 'antigravity',
      freshSpawn: true
    })
    expect(runtime.getTerminalOrchestrationCliTarget(WORKER_HANDLE).runsInAntigravity).toBe(true)
  })
})
