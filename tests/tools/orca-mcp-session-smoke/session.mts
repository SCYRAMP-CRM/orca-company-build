import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type {
  AgentSendResult,
  AgentWaitResult
} from '../../../src/shared/agent-conversations/agent-conversation-contracts'
import type { AgentSessionHistoryResult } from '../../../src/shared/agent-session/agent-session-wire'
import type { AgentJournalRenderItem } from '../../../src/shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionMcpResult } from '../../../src/shared/agent-session/options/protocol/agent-session-mcp'
import type { RuntimeWorktreeListResult } from '../../../src/shared/worktree/catalog/runtime-worktree-contracts'
import { checkTurn, orcaToolName, type SmokeTurn } from './turn-evidence.mjs'

export type Agent = 'claude' | 'codex'
export type Surface = 'bot-home' | 'workspace' | 'bot-worker'
export type Chat = {
  surface: Surface
  sessionId: string
  workspaceId: string
  providerSessionId?: string
}
type Call = <T>(method: string, params?: unknown, timeoutMs?: number) => Promise<T>

export type TurnContext = {
  call: Call
  record: (event: object) => Promise<void>
  agent: Agent
  platform: string | undefined
}

export type SmokeTargets = {
  projectId: string
  workspaceId: string
  bot: { id: string; name: string }
}

export function mcpStatusFor(
  call: Call,
  sessionId: string,
  includeOrcaControlTools?: true
): Promise<AgentSessionMcpResult> {
  return call('agentSession.mcp', {
    sessionId,
    operation: { action: 'status', ...(includeOrcaControlTools ? { includeOrcaControlTools } : {}) }
  })
}

function controlServer(result: AgentSessionMcpResult | null) {
  return result && 'servers' in result
    ? result.servers?.find(({ name }) => name === 'orca-control')
    : undefined
}

export async function codexBotCatalog(call: Call, sessionId: string) {
  const deadline = Date.now() + 20_000
  let result = await mcpStatusFor(call, sessionId, true)
  while (
    !controlServer(result)?.toolNames &&
    controlServer(result)?.status !== 'failed' &&
    Date.now() < deadline
  ) {
    await delay(250)
    result = await mcpStatusFor(call, sessionId, true)
  }
  return result
}

export function checkBotCatalog(server: ReturnType<typeof controlServer>) {
  assert(
    server?.status === 'connected' && server.toolNames,
    'Codex did not list the live bot MCP catalog'
  )
  assert.equal(server.toolNames.length, server.toolCount, 'The bot catalog must be complete')
  const names = new Set(server.toolNames.map((name) => orcaToolName(name) ?? name))
  assert.equal(names.size, server.toolCount, 'The bot catalog must identify each advertised tool')
  const botTools = ['list_bots', 'list_bot_work', 'list_bot_chats', 'list_bot_connected_services']
  const ownerTools = [
    'status',
    'list_projects',
    'list_workspaces',
    'create_workspace',
    'rename_workspace',
    'remove_workspace',
    'get_runtime_details',
    'get_app_settings',
    'update_app_settings',
    'list_agents'
  ]
  assert.deepEqual(
    botTools.filter((name) => !names.has(name)),
    [],
    'Missing bot MCP tools'
  )
  assert.deepEqual(
    ownerTools.filter((name) => names.has(name)),
    [],
    'Owner-only MCP tools in the bot catalog'
  )
}

export async function assertLiveBotCatalog(context: TurnContext, sessionId: string, phase: string) {
  const result = await codexBotCatalog(context.call, sessionId)
  const server = controlServer(result)
  await context.record({
    event: 'bot-worker-provider-catalog',
    sessionId,
    phase,
    toolNames: server?.toolNames
  })
  checkBotCatalog(server)
  return server?.toolNames?.map((name) => orcaToolName(name) ?? name) ?? []
}

export async function runTurn(
  chat: Chat,
  { projectId, workspaceId: fixtureWorkspaceId, bot }: SmokeTargets,
  phase: SmokeTurn['phase'],
  { call, record, agent, platform }: TurnContext,
  checkOwnerSettings?: true
): Promise<void> {
  const history = (sessionId: string) =>
    call<AgentSessionHistoryResult>('agentSession.history', {
      sessionId,
      direction: 'tail',
      limit: 60
    })
  const { sessionId, surface } = chat
  const isBot = surface !== 'workspace'
  const before = await history(sessionId)
  assert.equal(before.page.sessionId, sessionId)
  if (phase === 'resumed') {
    assert(chat.providerSessionId, 'A completed seed turn must have a saved provider ID')
    assert.equal(before.providerSession?.id, chat.providerSessionId, 'Saved chat provider ID')
  } else {
    assert(
      before.page.items.every(({ body }) => body.kind !== 'message' || body.role !== 'user'),
      'The fresh chat must not have a prior user turn'
    )
  }

  const rename = surface === 'workspace' && phase !== 'seed' ? `MCP Smoke ${randomUUID()}` : null
  const marker = `SMOKE-${randomUUID()}`
  const prompt =
    phase === 'seed'
      ? `This is a disposable smoke fixture. Reply with exactly ${marker} without using tools.`
      : [
          'This is a disposable smoke fixture. Use only the built-in Orca MCP tools for the operations below. Never use the shell or ask for input.',
          ...(isBot
            ? [
                'Call the Orca list_bots tool with allComputers false and verify that the entry marked self is your fixture bot.',
                'Call the Orca list_bot_work tool without a bot ID to read your own work.'
              ]
            : [
                'Call the Orca get_runtime_details tool.',
                ...(checkOwnerSettings
                  ? [
                      'I explicitly authorize this owner chat to read the fixture profile settings once. Call get_app_settings. Do not write settings.'
                    ]
                  : []),
                `Call the Orca list_workspaces tool with projectId ${JSON.stringify(projectId)} and confirm that it includes workspace ${JSON.stringify(fixtureWorkspaceId)}.`
              ]),
          ...(rename
            ? [
                `Call the Orca rename_workspace tool for workspace ${JSON.stringify(fixtureWorkspaceId)} and set its display name to ${JSON.stringify(rename)}.`
              ]
            : []),
          `When all requested calls succeed, reply with exactly ${marker}. If they are unavailable or fail, report the failure briefly.`
        ].join('\n')
  const sent = await call<AgentSendResult>('agent.send', {
    id: `orca_session_id:${sessionId}`,
    text: prompt
  })
  assert(
    sent.status === 'accepted',
    sent.status === 'refused' ? `${sent.code}: ${sent.message}` : ''
  )
  await record({ event: 'sent', surface, phase, sessionId, requestId: sent.receipt.requestId })
  const requiresCatalog = agent === 'codex' && isBot && phase !== 'seed'
  const catalog = requiresCatalog ? codexBotCatalog(call, sessionId).catch(() => null) : null
  const wait = await call<AgentWaitResult>(
    'agent.wait',
    { requestId: sent.receipt.requestId, timeoutMs: 180_000 },
    190_000
  )
  const after = await history(sessionId)
  const providerSessionId = after.providerSession?.id
  assert.equal(after.page.sessionId, sessionId)
  assert(providerSessionId, 'Expected a saved provider conversation ID')
  if (phase === 'resumed') {
    assert.equal(
      providerSessionId,
      chat.providerSessionId,
      'Provider conversation resumed without replacement'
    )
  }
  chat.providerSessionId = providerSessionId

  const from = before.page.window.newest?.sequence ?? 0
  const entries = await Promise.all(
    after.page.items
      .filter((item) => item.sequence > from)
      .map(async (item) => {
        if (item.body.kind !== 'tool-call' || !(item.shortened || item.body.output?.truncated)) {
          return item
        }
        return (
          (
            await call<{ item: AgentJournalRenderItem | null }>('agentSession.item', {
              sessionId,
              itemId: item.itemId
            })
          ).item ?? item
        )
      })
  )
  const mcpStatus = catalog
    ? await catalog
    : phase === 'seed'
      ? null
      : await mcpStatusFor(call, sessionId)
  const server = controlServer(mcpStatus)
  const turn: SmokeTurn = {
    phase,
    marker,
    projectId,
    workspaceId: fixtureWorkspaceId,
    rename,
    platform,
    ...(isBot ? { bot } : {}),
    ...(checkOwnerSettings ? { checkOwnerSettings } : {}),
    items: entries
  }
  const evidence = checkTurn(turn)
  await record({
    event: 'turn',
    agent,
    surface,
    phase,
    sessionId,
    providerSessionId,
    wait,
    mcpStatus: mcpStatus?.status,
    server: server && {
      status: server.status,
      tools: server.toolCount,
      toolNames: server.toolNames,
      error: server.error
    },
    ...evidence
  })
  assert(
    wait.status === 'done' && wait.outcome === 'success' && wait.turn === 'own',
    JSON.stringify(wait)
  )
  assert(evidence.answered, `${surface} ${phase}: fixture reply marker absent`)
  assert.deepEqual(evidence.shell, [], `${surface} ${phase}: shell calls`)
  if (requiresCatalog) {
    checkBotCatalog(server)
  }
  assert.deepEqual(evidence.missing, [], `${surface} ${phase}: missing successful Orca MCP calls`)
  if (server && server.status !== 'not-started') {
    assert.equal(server.status, 'connected', `${surface} ${phase}: provider MCP status`)
  }
  if (rename) {
    const listed = await call<RuntimeWorktreeListResult>('worktree.list', {
      repo: `id:${projectId}`
    })
    assert.equal(listed.worktrees.find(({ id }) => id === fixtureWorkspaceId)?.displayName, rename)
    await record({
      event: 'workspace-rename-confirmed',
      phase,
      workspaceId: fixtureWorkspaceId,
      name: rename
    })
  }
}
