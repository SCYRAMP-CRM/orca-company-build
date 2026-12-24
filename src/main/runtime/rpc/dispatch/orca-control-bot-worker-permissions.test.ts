import './testing/unused-default-rpc-methods.test-fixture'
import { randomUUID } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, it, vi } from 'vitest'
import { createOrcaSessionId } from '../../../../shared/agent-session/identity/orca-session-address'
import { agentSessionConversationView } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV } from '../../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import {
  ORCA_CONTROL_CALLER_FILE_ENV,
  orcaControlCallerFilePath
} from '../../../../shared/agent-session/lifecycle/launch/orca-control-caller-file'
import { writeNewOwnerOnlyFile } from '../../../../shared/secure-storage/secure-file-exclusive-write'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import * as botChatSession from '../../../bots/bot-chat-session'
import * as botLocalSignIns from '../../../bots/bot-local-sign-ins'
import { inProcessBotsDbWorkerClient } from '../../../bots/bot-work-worker.test-fixture'
import { makeTestBot } from '../../../bots/bot.test-fixture'
import { closeBotsDbStores } from '../../../bots/db-worker/bots-db-worker-entry'
import { botToolRelay } from '../../../bots/tool-relay/bot-tool-relay'
import * as connectorActions from '../../../connector-cloud/connector-actions'
import * as googleSlot from '../../../google/google-connect-slot'
import type { AgentJournalItemBody } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { connectorOfferOf } from '../../../../shared/bots/bot-connector-offer'
import { setStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { agentSessionRecordFixture } from '../../../native-chat/testing/agent-session-record-test-fixture'
import { issueOrcaControlToolCaller } from '../../agent-session/environment/shared-tool-process-callers'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import {
  mintStructuredWorkerHandle,
  mintStructuredWorkerPaneKey,
  structuredWorkerIdentities,
  structuredWorkerProcessIncarnation
} from '../../orchestration/terminal-authority/structured-sessions/structured-worker-identity'
import { defineMethod } from '../core'
import { BOT_METHODS } from '../methods/bots'
import { BOT_CONNECTOR_OFFER_METHOD } from '../methods/bots-connector-offer'
import { BOT_CONNECTORS_METHOD } from '../methods/bots-connectors'
import { BOT_ITEMS_METHODS } from '../methods/bots-items'
import { BOT_WORK_METHODS } from '../methods/bots-work'
import { CLIENT_UI_METHODS } from '../methods/client-state/client-ui'
import { CONNECTOR_ACT_METHOD } from '../methods/connector-act'
import { CONNECTOR_SLACK_MIRROR_METHODS } from '../methods/connectors/connector-slack-mirror'
import { STRUCTURED_AGENT_SESSION_TOOL_CALLER_METHODS } from '../methods/structured-sessions/identity/structured-agent-session-tool-caller'
import {
  callPermissionTool,
  loadPermissionMcp,
  startPermissionFixture
} from './testing/orca-control-mcp.test-fixture'

const takeTransport = vi.hoisted(() => vi.fn<() => InMemoryTransport>())
vi.mock('@modelcontextprotocol/sdk/server/stdio.js', () => ({
  StdioServerTransport: function () {
    return takeTransport()
  }
}))

it('uses the Dispatch bot for out-of-Home MCP reads while keeping owner and Home-only operations separate', async () => {
  const runtime = new OrcaRuntimeService()
  const db = new OrchestrationDb(':memory:')
  runtime.setOrchestrationDb(db)
  const cedarHome = createOrcaSessionId(randomUUID)
  const beechHome = createOrcaSessionId(randomUUID)
  const own = makeTestBot({ id: 'bot-cedar', name: 'Cedar', chatSessionId: cedarHome })
  const other = makeTestBot({
    id: 'bot-beech',
    name: 'Beech',
    folderWorkspaceId: 'beech-home',
    chatSessionId: beechHome
  })
  const itemWorker = inProcessBotsDbWorkerClient()
  const items = itemWorker.items(':memory:')
  vi.spyOn(runtime.botItems, 'store').mockReturnValue(items)
  const cedarActor = { kind: 'bot', botId: own.id, chatId: cedarHome } as const
  const beechActor = { kind: 'bot', botId: other.id, chatId: beechHome } as const
  const ownItem = await items.add(
    {
      ownerBotId: own.id,
      chatId: cedarHome,
      title: 'Cedar linked Item',
      status: 'working',
      source: { kind: 'home', title: null },
      links: []
    },
    cedarActor
  )
  const collaboration = await items.add(
    {
      ownerBotId: other.id,
      chatId: beechHome,
      title: 'Cedar request for Beech',
      status: 'working',
      source: { kind: 'home', title: null },
      links: [],
      madeBy: { botId: own.id, chatId: cedarHome }
    },
    cedarActor
  )
  const foreignItem = await items.add(
    {
      ownerBotId: other.id,
      chatId: beechHome,
      title: 'Beech private Item',
      status: 'working',
      source: { kind: 'home', title: null },
      links: []
    },
    beechActor
  )
  const ownerSession = randomUUID()
  const workerSession = randomUUID()
  const workspace = folderWorkspaceKey('worker-project')
  const records = new Map<string, ReturnType<typeof agentSessionRecordFixture>>(
    [
      [cedarHome, folderWorkspaceKey(own.folderWorkspaceId)],
      [beechHome, folderWorkspaceKey(other.folderWorkspaceId)],
      [ownerSession, workspace],
      [workerSession, workspace]
    ].map(([sessionId, workspaceId]) => [
      sessionId,
      agentSessionRecordFixture({ sessionId, location: { workspaceId } })
    ])
  )
  const conversations = new Map(
    [...records].map(([id, record]) => [id, agentSessionConversationView(record)])
  )
  const handle = mintStructuredWorkerHandle()
  const { dispatch, task } = db.createStartingWorkerDispatch({
    creator: { kind: 'session', orcaSessionId: cedarHome },
    taskRunId: 'run_legacy_local',
    taskSpec: 'Cedar fixture work',
    originRef: `bot-item:${ownItem.uid}`,
    maxDepth: 3,
    startOptions: { agent: 'codex' },
    runtimeEpoch: runtime.getRuntimeId()
  })
  db.prepareStartingWorkerAuthority({
    dispatchId: dispatch.id,
    handle,
    paneKey: mintStructuredWorkerPaneKey(workerSession),
    processIncarnation: structuredWorkerProcessIncarnation(workerSession),
    hostScope: JSON.stringify({ kind: 'local', hostId: 'local' }),
    worktreeId: workspace,
    setupState: 'not_applicable',
    effects: [],
    terminalOwnership: 'created'
  })
  db.markWorkerDispatchReady(dispatch.id)
  const foreignTask = db.createTask({ runId: 'run_legacy_local', spec: 'Beech fixture work' })
  const rows = [
    { botId: own.id, id: task.id, dispatchId: dispatch.id, title: task.spec },
    {
      botId: other.id,
      id: foreignTask.id,
      dispatchId: 'ctx_fixture_beech',
      title: foreignTask.spec
    }
  ]
  vi.spyOn(runtime.botWork, 'list').mockImplementation(async (botId) =>
    rows
      .filter((row) => row.botId === botId)
      .map(({ id, dispatchId, title }) => ({
        id,
        dispatchId,
        title,
        agent: null,
        state: null,
        workspace: null,
        server: null,
        pr: null,
        startedAt: null,
        source: { source: 'app', title: null }
      }))
  )
  vi.spyOn(runtime.bots, 'assertEnabled').mockReturnValue(undefined)
  vi.spyOn(runtime.bots, 'enabled').mockReturnValue(true)
  vi.spyOn(runtime.bots, 'list').mockReturnValue([own, other])
  vi.spyOn(runtime.bots, 'roster').mockResolvedValue(
    [own, other].map(({ id, name, agent }) => ({
      id,
      name,
      agent,
      paused: false,
      specialty: null,
      linked: []
    }))
  )
  vi.spyOn(runtime, 'ensureStructuredAgentSessionHost').mockResolvedValue()
  vi.spyOn(runtime, 'listAutomationsForScope').mockReturnValue({ automations: [], items: [] })
  vi.spyOn(botLocalSignIns, 'readGhSignIn').mockResolvedValue('signed-out')
  vi.spyOn(googleSlot, 'resolveGoogleConnect').mockResolvedValue(null)
  vi.spyOn(runtime, 'linearStatus').mockResolvedValue({ connected: false, viewer: null })
  const fixtureCloud = { cloudFeatures: () => new Set(['actions', 'places']), status: () => 'ok' }
  vi.spyOn(runtime, 'getConnectorCloud').mockImplementation(() => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Inventory reads only cloud features and status before using the synthetic transport below.
    return fixtureCloud as unknown as ReturnType<OrcaRuntimeService['getConnectorCloud']>
  })
  const cloudReads: { botId: string; verb: string; turnFor?: string }[] = []
  vi.spyOn(connectorActions, 'postConnectorAction').mockImplementation(
    async (_cloud, { botId, verb, turnFor }) => {
      cloudReads.push({ botId, verb, turnFor })
      return {
        ok: true,
        value: {
          ok: true,
          result:
            verb === 'capabilities'
              ? { sources: [] }
              : { workspaces: [{ source: 'slack', ref: `slack:${botId}:workspace`, label: botId }] }
        }
      }
    }
  )
  const connectorCards: { sessionId: string; offer: ReturnType<typeof connectorOfferOf> }[] = []
  let machineName = 'Fixture owner host'
  vi.spyOn(runtime, 'getClientSettings').mockImplementation(() => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The app settings projection accepts omitted optional values, and this fixture reads only machineName.
    return { machineName } as ReturnType<OrcaRuntimeService['getClientSettings']>
  })
  vi.spyOn(runtime, 'updateClientSettings').mockImplementation(async (changes) => {
    machineName = changes.machineName ?? machineName
    return runtime.getClientSettings()
  })
  setStructuredAgentSessionHost(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The RPC fixture supplies the persisted conversation and publication methods exercised by the test.
    {
      publishBackgroundTasks: () => {},
      captureAgentStartDestination: async (sessionId: string) => ({
        sessionId,
        epoch: 'fixture',
        contextId: null
      }),
      appendAgentStart: async (
        { sessionId }: { sessionId: string },
        { body }: { body: AgentJournalItemBody }
      ) => {
        connectorCards.push({ sessionId, offer: connectorOfferOf(body) })
        return true
      },
      deps: {
        store: {
          getConversation: (id: string) => conversations.get(id) ?? null,
          listConversations: () => [...conversations.values()],
          requireWritableRecord: (id: string) => records.get(id),
          getVisibleSessionTabIndex: () => ({ present: true, sessionIds: [...records.keys()] })
        }
      }
    } as never
  )
  const replacement = randomUUID()
  const resets: string[] = []
  const openedChats: string[] = []
  const memory = new Map([
    [own.id, 'Cedar saved fact'],
    [other.id, 'Beech saved fact']
  ])
  vi.spyOn(botChatSession, 'runtimeBotChats').mockReturnValue({
    ...botChatSession.runtimeBotChats(runtime),
    reset: async (botId) => {
      resets.push(botId)
      return replacement
    }
  })
  vi.spyOn(runtime.bots.memory, 'forget').mockImplementation(
    async (botId, _path, fact) => memory.get(botId) === fact && memory.delete(botId)
  )
  vi.spyOn(runtime, 'publishStructuredAgentSessionTab').mockImplementation(
    async ({ sessionId }) => {
      openedChats.push(sessionId)
    }
  )

  let host: Awaited<ReturnType<typeof startPermissionFixture>> | undefined
  const grants: ReturnType<typeof issueOrcaControlToolCaller>[] = []
  try {
    const fixture = await startPermissionFixture(runtime, [
      ...STRUCTURED_AGENT_SESSION_TOOL_CALLER_METHODS,
      ...BOT_WORK_METHODS,
      ...BOT_ITEMS_METHODS.filter(({ name }) =>
        ['bots.items.list', 'bots.items.show', 'bots.items.set', 'bots.items.done'].includes(name)
      ),
      BOT_CONNECTOR_OFFER_METHOD,
      BOT_CONNECTORS_METHOD,
      CONNECTOR_ACT_METHOD,
      ...CONNECTOR_SLACK_MIRROR_METHODS.filter(({ name }) => name === 'connector.slackMirror.set'),
      ...BOT_METHODS.filter(({ name }) =>
        [
          'bots.roster',
          'bots.chats',
          'bots.chats.open',
          'bots.chat.reset',
          'bots.memory.forget'
        ].includes(name)
      ),
      ...CLIENT_UI_METHODS.filter(
        ({ name }) => name === 'settings.get' || name === 'settings.update'
      ),
      defineMethod({
        name: 'status.get',
        permission: 'workspace',
        share: 'not-shared',
        params: null,
        handler: () => ({ machineName, capabilities: [] })
      })
    ])
    host = fixture
    const { runOrcaControlMcp } = await loadPermissionMcp()
    const withCaller = async (
      principal: 'bot' | 'owner',
      caller: Record<string, string>,
      verify: (client: Client, revoke: () => void) => Promise<void>
    ) => {
      const grant = issueOrcaControlToolCaller(caller)
      grants.push(grant)
      const locator = randomUUID()
      const path = orcaControlCallerFilePath(fixture.userDataPath, locator)
      if (!path || !(await writeNewOwnerOnlyFile(path, grant.token, () => true))) {
        throw new Error('Could not write the fixture caller grant')
      }
      vi.stubEnv(ORCA_CONTROL_CALLER_FILE_ENV, locator)
      vi.stubEnv(ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV, principal)
      vi.stubEnv('ORCA_STRUCTURED_SESSION', '1')
      vi.stubEnv('ORCA_AGENT_SESSION_ID', caller.ORCA_AGENT_SESSION_ID)
      vi.stubEnv('ORCA_TERMINAL_HANDLE', caller.ORCA_TERMINAL_HANDLE)
      vi.stubEnv('ORCA_BOT_TOOLS_TOKEN', undefined)
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
      takeTransport.mockReturnValueOnce(serverSide)
      const client = new Client({ name: 'worker-scope-fixture', version: '1.0.0' })
      try {
        await runOrcaControlMcp()
        await client.connect(clientSide)
        await verify(client, grant.revoke)
      } finally {
        await clientSide.close()
      }
    }
    const { token } = await botToolRelay.grant(own.id, {})
    const { token: foreignToken } = await botToolRelay.grant(other.id, {})
    await withCaller(
      'bot',
      {
        ORCA_AGENT_SESSION_ID: workerSession,
        ORCA_TERMINAL_HANDLE: handle,
        ORCA_BOT_TOOLS_TOKEN: token
      },
      async (client, revoke) => {
        expect(
          await callPermissionTool(client, 'list_bots', { allComputers: false })
        ).toMatchObject({
          bots: [{ id: own.id, self: true }, expect.not.objectContaining({ self: true })]
        })
        expect(await callPermissionTool(client, 'list_bot_work')).toMatchObject({
          botName: 'Cedar',
          items: [{ dispatchId: dispatch.id, title: 'Cedar fixture work' }]
        })
        expect(await callPermissionTool(client, 'list_bot_chats', { all: true })).toMatchObject({
          bot: 'Cedar',
          chats: [{ id: cedarHome, home: true }]
        })
        for (const [tool, args] of [
          ['list_bot_chats', { botId: other.id, all: true }],
          ['open_bot_chat', { botId: other.id, chatId: beechHome }]
        ] as const) {
          expect(await callPermissionTool(client, tool, args, true)).toMatchObject({
            code: 'invalid_argument',
            message: 'A bot can act only on itself.'
          })
        }
        expect(
          await callPermissionTool(client, 'list_bot_work', { botId: other.id }, true)
        ).toMatchObject({
          code: 'invalid_argument'
        })
        const rpc = fixture.runtimeClient()
        const params = { botToken: token, callerSessionId: workerSession }
        expect(await callPermissionTool(client, 'list_items')).toMatchObject({
          botId: own.id,
          items: [{ title: 'Cedar linked Item' }]
        })
        expect(await callPermissionTool(client, 'show_item', { item: ownItem.uid })).toMatchObject({
          item: { title: 'Cedar linked Item' }
        })
        expect(
          await callPermissionTool(client, 'show_item', { item: collaboration.uid })
        ).toMatchObject({
          item: { title: 'Cedar request for Beech' }
        })
        expect(
          await callPermissionTool(client, 'show_item', { item: foreignItem.uid }, true)
        ).toMatchObject({
          code: 'not_found'
        })
        await expect(
          rpc.call('bots.items.show', { ...params, item: ownItem.uid, botId: other.id })
        ).rejects.toMatchObject({
          code: 'invalid_argument',
          message: expect.stringContaining('selected bot')
        })
        await expect(
          rpc.call('bots.items.list', { ...params, botId: other.id })
        ).rejects.toMatchObject({ code: 'invalid_argument' })
        for (const [tool, args] of [
          ['update_item', { item: ownItem.uid, title: 'Unexpected Item edit' }],
          ['complete_item', { item: ownItem.uid }]
        ] as const) {
          expect(await callPermissionTool(client, tool, args, true)).toMatchObject({
            code: 'invalid_argument',
            message: expect.stringContaining('own chats')
          })
        }
        expect(await items.get(ownItem.uid)).toMatchObject({
          title: 'Cedar linked Item',
          status: 'working'
        })

        expect(await callPermissionTool(client, 'list_bot_connected_services')).toMatchObject({
          bot: 'Cedar',
          workspaces: [{ label: own.id }]
        })
        expect(
          await callPermissionTool(client, 'offer_service_connection', { source: 'github' })
        ).toMatchObject({ offered: true, source: 'github' })
        expect(connectorCards).toEqual([
          { sessionId: workerSession, offer: { botId: own.id, source: 'github' } }
        ])
        for (const method of ['bots.connectors', 'bots.connector.offer']) {
          await expect(
            rpc.call(method, { ...params, source: 'github', botToken: foreignToken })
          ).rejects.toMatchObject({ code: 'invalid_argument' })
          await expect(
            rpc.call(method, { ...params, source: 'github', callerSessionId: beechHome })
          ).rejects.toMatchObject({ code: 'invalid_argument' })
        }
        await expect(
          rpc.call('connector.act', {
            sessionId: workerSession,
            verb: 'reply',
            args: { text: 'Synthetic reply' }
          })
        ).rejects.toMatchObject({ code: 'not_a_bot_session' })
        await expect(
          rpc.call('connector.slackMirror.set', { sessionId: workerSession, on: true })
        ).rejects.toMatchObject({
          code: 'invalid_argument',
          message: expect.stringContaining('Only the owner')
        })
        expect(cloudReads).toHaveLength(2)
        expect(cloudReads).toEqual(
          expect.arrayContaining([
            { botId: own.id, verb: 'capabilities', turnFor: undefined },
            { botId: own.id, verb: 'places', turnFor: undefined }
          ])
        )
        expect(connectorCards).toHaveLength(1)
        await expect(
          rpc.call('bots.work.list', { ...params, botId: own.id })
        ).resolves.toMatchObject({
          result: {
            botName: 'Cedar',
            items: [{ dispatchId: dispatch.id, title: 'Cedar fixture work' }]
          }
        })
        await expect(
          rpc.call('bots.work.list', { ...params, botId: other.id })
        ).rejects.toMatchObject({
          code: 'invalid_argument'
        })
        await expect(
          rpc.call('bots.chats.open', { ...params, bot: other.name, chatId: beechHome })
        ).rejects.toMatchObject({
          code: 'invalid_argument',
          message: expect.stringContaining('owner selector')
        })
        expect(openedChats).toEqual([])
        for (const method of ['bots.roster', 'bots.work.list']) {
          await expect(
            rpc.call(method, { ...params, botToken: foreignToken })
          ).rejects.toMatchObject({ code: 'invalid_argument' })
          await expect(
            rpc.call(method, {
              ...params,
              callerSessionId: ownerSession
            })
          ).rejects.toMatchObject({ code: 'invalid_argument' })
        }
        expect((await client.listTools()).tools.map(({ name }) => name)).not.toContain(
          'get_app_settings'
        )
        await expect(
          client.callTool({ name: 'get_app_settings', arguments: {} })
        ).resolves.toMatchObject({
          isError: true
        })
        await expect(
          client.callTool({
            name: 'update_app_settings',
            arguments: { changes: { machineName: 'Unexpected fixture name' }, confirm: true }
          })
        ).resolves.toMatchObject({ isError: true })
        expect(machineName).toBe('Fixture owner host')
        expect(
          await callPermissionTool(client, 'new_bot_home_chat', { botId: own.id }, true)
        ).toMatchObject({
          code: 'invalid_argument',
          message: expect.stringContaining('Home Chat')
        })
        expect(
          await callPermissionTool(client, 'new_bot_home_chat', { botId: other.id }, true)
        ).toMatchObject({
          code: 'invalid_argument',
          message: 'A bot can act only on itself.'
        })
        expect(resets).toEqual([])
        expect(
          await callPermissionTool(
            client,
            'forget_bot_memory',
            { botId: other.id, fact: 'Beech saved fact' },
            true
          )
        ).toMatchObject({
          code: 'invalid_argument',
          message: 'A bot can act only on itself.'
        })
        expect(memory.get(other.id)).toBe('Beech saved fact')

        await botToolRelay.revoke(own.id)
        for (const method of ['bots.roster', 'bots.work.list']) {
          await expect(rpc.call(method, params)).rejects.toMatchObject({ code: 'invalid_argument' })
        }
        for (const method of [
          'bots.items.list',
          'bots.items.show',
          'bots.connectors',
          'bots.connector.offer'
        ]) {
          await expect(
            rpc.call(method, { ...params, item: ownItem.uid, source: 'github' })
          ).rejects.toMatchObject({ code: 'invalid_argument' })
        }
        revoke()
        await expect(client.listTools()).rejects.toMatchObject({ code: -32000 })
        await expect(
          client.callTool({ name: 'list_bot_work', arguments: {} })
        ).rejects.toMatchObject({
          code: -32000
        })
      }
    )

    await withCaller('owner', { ORCA_AGENT_SESSION_ID: ownerSession }, async (client) => {
      expect(await callPermissionTool(client, 'get_app_settings')).toMatchObject({
        settings: { machineName: 'Fixture owner host' }
      })
      expect(
        await callPermissionTool(client, 'update_app_settings', {
          changes: { machineName: 'Authorized fixture name' },
          confirm: true
        })
      ).toMatchObject({ settings: { machineName: 'Authorized fixture name' } })
      expect(await callPermissionTool(client, 'list_bot_work', { botId: other.id })).toMatchObject({
        botName: 'Beech',
        items: [{ title: 'Beech fixture work' }]
      })
      expect(
        await callPermissionTool(client, 'show_item', { item: foreignItem.uid })
      ).toMatchObject({
        item: { title: 'Beech private Item' }
      })
      await expect(
        fixture.runtimeClient().call('bots.chats.open', { bot: other.name, chatId: beechHome })
      ).resolves.toMatchObject({ result: { bot: 'Beech', chatId: beechHome, focused: false } })
      expect(await callPermissionTool(client, 'new_bot_home_chat', { botId: other.id })).toEqual({
        sessionId: replacement
      })
    })
    expect(openedChats).toEqual([beechHome])
    expect(resets).toEqual([other.id])
  } finally {
    for (const grant of grants) {
      grant.revoke()
    }
    botToolRelay.close()
    structuredWorkerIdentities.forget(handle)
    setStructuredAgentSessionHost(null)
    await host?.close()
    itemWorker.dispose()
    closeBotsDbStores()
    db.close()
    vi.restoreAllMocks()
  }
})
