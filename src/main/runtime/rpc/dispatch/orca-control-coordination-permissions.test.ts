import './testing/unused-default-rpc-methods.test-fixture'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { expect, it, vi } from 'vitest'
import { agentSessionConversationView } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import type { Automation } from '../../../../shared/automations/automation-definition'
import { AUTOMATION_BOT_CALLER_RUNTIME_CAPABILITY } from '../../../../shared/automations/automation-runtime-capabilities'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { makeTestBot } from '../../../bots/bot.test-fixture'
import type { BotItemRecord } from '../../../bots/bot-items-schema'
import { BotItemsStore } from '../../../bots/bot-items-store'
import { botToolRelay } from '../../../bots/tool-relay/bot-tool-relay'
import { setStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { agentSessionRecordFixture } from '../../../native-chat/testing/agent-session-record-test-fixture'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import { defineMethod } from '../core'
import { AUTOMATION_METHODS } from '../methods/automations/automations'
import { BOT_ITEMS_METHODS } from '../methods/bots-items'
import { BOT_METHODS } from '../methods/bots'
import {
  callPermissionTool,
  connectPermissionClient,
  loadPermissionMcp,
  startPermissionFixture
} from './testing/orca-control-mcp.test-fixture'

function schedule(id: string, botId: string, workspaceId: string): Automation {
  return {
    id,
    name: id,
    prompt: 'Read synthetic state',
    precheck: null,
    agentId: 'claude',
    bot: { botId, runsIn: 'chat', resultsTo: 'chat' },
    projectId: '',
    executionTargetType: 'local',
    executionTargetId: '',
    schedulerOwner: 'local_host_service',
    workspaceMode: 'existing',
    workspaceId,
    baseBranch: null,
    reuseSession: false,
    timezone: 'UTC',
    rrule: 'FREQ=DAILY',
    dtstart: 10,
    enabled: true,
    nextRunAt: 20,
    missedRunPolicy: 'run_once_within_grace',
    missedRunGraceMinutes: 10,
    createdAt: 1,
    updatedAt: 1
  }
}

it('applies the calling account to Items and admits runs only for the calling bot automations', async () => {
  const runtime = new OrcaRuntimeService()
  const chat = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const folder = folderWorkspaceKey('home-a')
  const bot = makeTestBot({
    id: 'mcp-test-coordinator',
    folderWorkspaceId: 'home-a',
    chatSessionId: chat
  })
  const otherBot = makeTestBot({ id: 'other-bot', folderWorkspaceId: 'home-b' })
  const record = agentSessionRecordFixture({ sessionId: chat, location: { workspaceId: folder } })
  const view = agentSessionConversationView(record)
  const db = new OrchestrationDb(':memory:')
  runtime.setOrchestrationDb(db)
  db.recordBotConversationActsFor(chat, {
    actsFor: [
      { kind: 'person', source: 'orca', userId: 'alice', workspaceId: null, role: 'member' }
    ]
  })
  setStructuredAgentSessionHost(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Permission checks use the records without launching an agent.
    {
      deps: {
        store: {
          getConversation: (id: string) => (id === chat ? view : null),
          listConversations: () => [view],
          getVisibleSessionTabIndex: () => ({ present: false, sessionIds: [] }),
          requireWritableRecord: () => record
        }
      }
    } as never
  )
  vi.spyOn(runtime, 'ensureStructuredAgentSessionHost').mockResolvedValue()
  vi.spyOn(runtime.bots, 'assertEnabled').mockReturnValue(undefined)
  vi.spyOn(runtime.bots, 'enabled').mockReturnValue(true)
  vi.spyOn(runtime.bots, 'list').mockReturnValue([bot, otherBot])
  vi.spyOn(runtime.bots, 'roster').mockResolvedValue([
    { id: bot.id, name: bot.name, agent: 'claude', paused: false, specialty: null, linked: [] }
  ])

  const items = BotItemsStore.open(':memory:')
  for (const account of ['alice', 'bob']) {
    items.add(
      {
        ownerBotId: bot.id,
        chatId: chat,
        title: account,
        source: { kind: 'home', title: null },
        status: 'working',
        links: [],
        actsForAccounts: [account]
      },
      { kind: 'bot', botId: bot.id, chatId: chat }
    )
  }
  vi.spyOn(runtime, 'botItems', 'get').mockReturnValue(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The test uses real Item storage and a minimal view projection.
    {
      store: () => items,
      views: async (rows: BotItemRecord[]) => rows.map(({ title, status }) => ({ title, status }))
    } as never
  )

  const own = schedule('own-schedule', bot.id, folder)
  const foreign = schedule(
    'other-schedule',
    otherBot.id,
    folderWorkspaceKey(otherBot.folderWorkspaceId)
  )
  vi.spyOn(runtime, 'listAutomationsForScope').mockReturnValue({
    automations: [own, foreign],
    items: [own, foreign].map(({ id }) => ({ automationId: id, selector: { kind: 'self' } }))
  })
  vi.spyOn(runtime, 'showAutomation').mockImplementation((id) => {
    if (id === own.id) {
      return own
    }
    if (id === foreign.id) {
      return foreign
    }
    throw new Error('Unknown fixture automation')
  })
  vi.spyOn(runtime, 'automationOwnerPrecondition').mockReturnValue({ selector: { kind: 'self' } })
  const runs: string[] = []
  vi.spyOn(runtime, 'runAutomationNow').mockImplementation(
    async (automationId, _owner, beforeWrite) => {
      beforeWrite?.()
      runs.push(automationId)
      return {
        id: 'synthetic-run',
        automationId,
        title: 'Fixture',
        scheduledFor: 10,
        status: 'pending',
        trigger: 'manual',
        workspaceId: folder,
        sessionKind: 'chat',
        chatSessionId: null,
        terminalSessionId: null,
        terminalPaneKey: null,
        terminalPtyId: null,
        outputSnapshot: null,
        precheckResult: null,
        usage: null,
        error: null,
        startedAt: null,
        dispatchedAt: null,
        createdAt: 10
      }
    }
  )

  const host = await startPermissionFixture(runtime, [
    ...AUTOMATION_METHODS,
    ...BOT_ITEMS_METHODS,
    ...BOT_METHODS.filter(({ name }) => name === 'bots.roster' || name === 'bots.chat.reset'),
    defineMethod({
      name: 'status.get',
      permission: 'workspace',
      share: 'not-shared',
      params: null,
      handler: () => ({ capabilities: [AUTOMATION_BOT_CALLER_RUNTIME_CAPABILITY] })
    })
  ])
  let server: McpServer | undefined
  let tokenlessServer: McpServer | undefined
  try {
    const { token } = await botToolRelay.grant(bot.id, {})
    vi.stubEnv('ORCA_BOT_TOOLS_TOKEN', token)
    vi.stubEnv('ORCA_AGENT_SESSION_ID', chat)
    const { createOrcaControlMcp } = await loadPermissionMcp()
    server = createOrcaControlMcp(host.runtimeClient(), 'bot')

    const client = await connectPermissionClient(server)
    expect(await callPermissionTool(client, 'list_items')).toMatchObject({
      items: [{ title: 'alice' }]
    })
    expect(await callPermissionTool(client, 'list_items', { everyone: true })).toMatchObject({
      items: expect.arrayContaining([
        { title: 'alice', status: 'working' },
        { title: 'bob', status: 'working' }
      ])
    })
    expect(await callPermissionTool(client, 'list_automations')).toMatchObject({
      automations: [{ id: own.id }],
      items: [{ automationId: own.id }]
    })
    expect(await callPermissionTool(client, 'run_automation', { id: own.id })).toMatchObject({
      run: { automationId: own.id }
    })
    expect(
      await callPermissionTool(client, 'run_automation', { id: foreign.id }, true)
    ).toMatchObject({
      code: 'invalid_argument'
    })
    expect(
      await callPermissionTool(client, 'new_bot_home_chat', { botId: otherBot.id }, true)
    ).toMatchObject({ code: 'invalid_argument' })
    await botToolRelay.revoke(bot.id)
    expect(await callPermissionTool(client, 'run_automation', { id: own.id }, true)).toMatchObject({
      code: 'invalid_argument'
    })

    vi.stubEnv('ORCA_BOT_TOOLS_TOKEN', undefined)
    tokenlessServer = createOrcaControlMcp(host.runtimeClient(), 'bot')
    const tokenless = await connectPermissionClient(tokenlessServer)
    expect(await callPermissionTool(tokenless, 'list_automations', {}, true)).toMatchObject({
      code: 'permission_denied'
    })
    expect(
      await callPermissionTool(tokenless, 'run_automation', { id: foreign.id }, true)
    ).toMatchObject({ code: 'permission_denied' })
    expect(runs).toEqual([own.id])
  } finally {
    botToolRelay.close()
    await tokenlessServer?.close()
    await server?.close()
    await host.close()
    setStructuredAgentSessionHost(null)
    items.dispose()
    db.close()
    vi.restoreAllMocks()
  }
})
