// The Lead Bot's reads across its owner's bots, over a private RPC server and the real MCP server:
// what it sees, and that every other caller is refused.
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
import { registerBotSatelliteWorkspace } from '../../../../shared/bots/bot-homes'
import { writeNewOwnerOnlyFile } from '../../../../shared/secure-storage/secure-file-exclusive-write'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import * as agentsHost from '../../../agents/agents-host'
import * as chatTree from '../../../bots/bot-chat-tree-workers'
import { inProcessBotsDbWorkerClient } from '../../../bots/bot-work-worker.test-fixture'
import { makeTestBot } from '../../../bots/bot.test-fixture'
import { closeBotsDbStores } from '../../../bots/db-worker/bots-db-worker-entry'
import { botToolRelay } from '../../../bots/tool-relay/bot-tool-relay'
import { setStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { agentSessionRecordFixture } from '../../../native-chat/testing/agent-session-record-test-fixture'
import { issueOrcaControlToolCaller } from '../../agent-session/environment/shared-tool-process-callers'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import { BOT_ITEMS_METHODS } from '../methods/bots-items'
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

type Listed = { items: { title: string; owner: { name: string } }[]; counts: unknown }
type Overview = {
  bots: {
    botName: string
    counts: unknown
    items: { title: string; place: string }[]
    chats: { id: string; place: string; lastAsked: string | null; lastSaid: string | null }[]
  }[]
}

it("gives only the Lead Bot's own chat every bot of its owner, read only", async () => {
  const runtime = new OrcaRuntimeService()
  const db = new OrchestrationDb(':memory:')
  runtime.setOrchestrationDb(db)
  const leadHome = createOrcaSessionId(randomUUID)
  const leadTeammateChat = createOrcaSessionId(randomUUID)
  const cedarHome = createOrcaSessionId(randomUUID)
  const cedarFloor = createOrcaSessionId(randomUUID)
  const memberHome = createOrcaSessionId(randomUUID)
  const bot = (id: string, name: string, chatSessionId: string) =>
    makeTestBot({ id, name, chatSessionId, folderWorkspaceId: `${id}-home` })
  const lead = bot('bot-lead', 'Lead Bot', leadHome)
  const cedar = bot('bot-cedar', 'Cedar', cedarHome)
  // Another CRM user's bot on this computer.
  const member = bot('bot-member', 'Maple', memberHome)
  const bots = [lead, cedar, member]
  const floorWorkspace = 'folder:cedar-floor'
  registerBotSatelliteWorkspace(cedar.id, floorWorkspace)

  const users = new Map([
    ['owner', 'owner'],
    ['maya', 'member']
  ])
  const fakeAgents = {
    current: () => ({
      ownerActor: () => ({ userId: 'owner', orgId: 'org', displayName: 'Owner', role: 'owner' }),
      actorOf: (userId: string) => ({ userId, role: users.get(userId) })
    }),
    remote: {
      listInstances: async () => ({
        items: [
          { id: lead.id, ownerUserId: 'owner' },
          { id: member.id, ownerUserId: 'maya' }
        ],
        total: 2
      })
    }
  }
  vi.spyOn(agentsHost, 'usesAgents').mockResolvedValue(true)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the reads use only these two.
  vi.spyOn(agentsHost, 'agentsServiceFor').mockResolvedValue(fakeAgents as never)
  vi.spyOn(chatTree, 'agentSidebarChats').mockImplementation(async (_runtime, botId) => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only floorName is read.
    return new Map(botId === cedar.id ? [[cedarFloor, { floorName: 'Alpha' } as never]] : [])
  })

  const itemWorker = inProcessBotsDbWorkerClient()
  const items = itemWorker.items(':memory:')
  vi.spyOn(runtime.botItems, 'store').mockReturnValue(items)
  const add = (ownerBotId: string, chatId: string, title: string) =>
    items.add(
      {
        ownerBotId,
        chatId,
        title,
        status: 'working',
        source: { kind: 'home', title: null },
        links: []
      },
      { kind: 'bot', botId: ownerBotId, chatId }
    )
  const leadItem = await add(lead.id, leadHome, 'Lead plan')
  await add(cedar.id, cedarHome, 'Cedar home issue')
  const floorItem = await add(cedar.id, cedarFloor, 'Cedar floor issue')
  const memberItem = await add(member.id, memberHome, "Maya's private issue")

  const records = new Map(
    (
      [
        [leadHome, folderWorkspaceKey(lead.folderWorkspaceId)],
        [leadTeammateChat, folderWorkspaceKey(lead.folderWorkspaceId)],
        [cedarHome, folderWorkspaceKey(cedar.folderWorkspaceId)],
        [cedarFloor, floorWorkspace],
        [memberHome, folderWorkspaceKey(member.folderWorkspaceId)]
      ] as const
    ).map(([sessionId, workspaceId]) => [
      sessionId as string,
      agentSessionRecordFixture({ sessionId, location: { workspaceId } })
    ])
  )
  const conversations = new Map(
    [...records].map(([id, record]) => [
      id,
      {
        ...agentSessionConversationView(record),
        lastTurn: { at: 1, prompt: `asked ${id}`, reply: `answered ${id}` }
      }
    ])
  )
  db.recordBotConversationActsFor(leadTeammateChat, {
    actsFor: [{ kind: 'person', source: 'orca', userId: 'maya', workspaceId: null, role: 'member' }]
  })
  setStructuredAgentSessionHost(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the reads use only these records.
    {
      publishBackgroundTasks: () => {},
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
  vi.spyOn(runtime.bots, 'assertEnabled').mockReturnValue(undefined)
  vi.spyOn(runtime.bots, 'enabled').mockReturnValue(true)
  vi.spyOn(runtime.bots, 'list').mockImplementation(() => bots)
  vi.spyOn(runtime, 'ensureStructuredAgentSessionHost').mockResolvedValue()
  vi.spyOn(runtime, 'listAutomationsForScope').mockReturnValue({ automations: [], items: [] })

  let fixture: Awaited<ReturnType<typeof startPermissionFixture>> | undefined
  try {
    fixture = await startPermissionFixture(runtime, [
      ...STRUCTURED_AGENT_SESSION_TOOL_CALLER_METHODS,
      ...BOT_ITEMS_METHODS
    ])
    const host = fixture
    const { runOrcaControlMcp } = await loadPermissionMcp()
    const asChat = async (
      chat: string,
      token: string,
      verify: (client: Client) => Promise<void>
    ) => {
      const grant = issueOrcaControlToolCaller({
        ORCA_AGENT_SESSION_ID: chat,
        ORCA_BOT_TOOLS_TOKEN: token
      })
      const locator = randomUUID()
      const path = orcaControlCallerFilePath(host.userDataPath, locator)
      if (!path || !(await writeNewOwnerOnlyFile(path, grant.token, () => true))) {
        throw new Error('Could not write the fixture caller grant')
      }
      vi.stubEnv(ORCA_CONTROL_CALLER_FILE_ENV, locator)
      vi.stubEnv(ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV, 'bot')
      vi.stubEnv('ORCA_STRUCTURED_SESSION', '1')
      vi.stubEnv('ORCA_AGENT_SESSION_ID', chat)
      vi.stubEnv('ORCA_BOT_TOOLS_TOKEN', undefined)
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
      takeTransport.mockReturnValueOnce(serverSide)
      const client = new Client({ name: 'lead-bot-fixture', version: '1.0.0' })
      try {
        await runOrcaControlMcp()
        await client.connect(clientSide)
        await verify(client)
      } finally {
        await clientSide.close()
        grant.revoke()
      }
    }
    const { token: leadToken } = await botToolRelay.grant(lead.id, {})
    const { token: cedarToken } = await botToolRelay.grant(cedar.id, {})
    const titles = (result: unknown) => (result as Listed).items.map((item) => item.title).sort()
    const perBot = new Map<string, Listed>()

    await asChat(leadHome, leadToken, async (client) => {
      for (const entry of [cedar, lead]) {
        perBot.set(
          entry.name,
          (await callPermissionTool(client, 'list_items', { botId: entry.id })) as Listed
        )
      }
      // The Lead Bot's own list is the merged queue, each item still its own bot's.
      const queue = (await callPermissionTool(client, 'list_items')) as Listed
      expect(titles(perBot.get('Cedar'))).toEqual(['Cedar floor issue', 'Cedar home issue'])
      // Naming itself is its own queue too.
      expect(titles(perBot.get('Lead Bot'))).toEqual(titles(queue))
      expect(titles(queue)).toEqual(['Cedar floor issue', 'Cedar home issue', 'Lead plan'])
      expect(queue.items.map((item) => item.owner.name).sort()).toEqual([
        'Cedar',
        'Cedar',
        'Lead Bot'
      ])
      expect(queue.counts).toEqual({ working: 3 })
      // One item a page walks all of them once.
      const seen: string[] = []
      let cursor: string | undefined
      do {
        const page = (await callPermissionTool(client, 'list_items', {
          limit: 1,
          ...(cursor ? { cursor } : {})
        })) as Listed & { nextCursor?: string }
        seen.push(...page.items.map((item) => item.title))
        cursor = page.nextCursor
      } while (cursor)
      expect(seen.sort()).toEqual(titles(queue))

      const all = (await callPermissionTool(client, 'list_all_bot_items')) as Overview
      expect(all.bots.map((entry) => entry.botName)).toEqual(['Lead Bot', 'Cedar'])
      const [leadView, cedarView] = all.bots
      expect(leadView!.counts).toEqual({ working: 1 })
      expect(cedarView!.counts).toEqual(perBot.get('Cedar')!.counts)
      expect(cedarView!.items.map((item) => [item.title, item.place]).sort()).toEqual([
        ['Cedar floor issue', 'Floor Alpha'],
        ['Cedar home issue', 'Home']
      ])
      expect(cedarView!.chats.find((chat) => chat.id === cedarFloor)).toMatchObject({
        place: 'Floor Alpha',
        lastAsked: `asked ${cedarFloor}`,
        lastSaid: `answered ${cedarFloor}`
      })

      expect(
        await callPermissionTool(client, 'show_item', { item: floorItem.uid, botId: cedar.id })
      ).toMatchObject({ item: { title: 'Cedar floor issue' } })
      for (const [tool, args] of [
        ['show_item', { item: memberItem.uid }],
        ['list_items', { botId: member.id }],
        ['list_all_bot_items', { botId: member.id }],
        ['update_item', { item: floorItem.uid, title: 'Changed by the lead' }]
      ] as const) {
        await callPermissionTool(client, tool, args, true)
      }
      expect(await items.get(floorItem.uid)).toMatchObject({
        title: 'Cedar floor issue',
        ownerBotId: cedar.id
      })
    })

    const refused = async (client: Client) => {
      await callPermissionTool(client, 'list_all_bot_items', {}, true)
      await callPermissionTool(client, 'list_items', { botId: member.id }, true)
    }
    // Another bot: its own items only.
    await asChat(cedarHome, cedarToken, async (client) => {
      await refused(client)
      await callPermissionTool(client, 'list_items', { botId: lead.id }, true)
      await callPermissionTool(client, 'show_item', { item: leadItem.uid }, true)
      expect(titles(await callPermissionTool(client, 'list_items'))).toEqual([
        'Cedar floor issue',
        'Cedar home issue'
      ])
    })
    // The Lead Bot's chat for a teammate: its own items only.
    await asChat(leadTeammateChat, leadToken, async (client) => {
      await callPermissionTool(client, 'list_all_bot_items', {}, true)
      await callPermissionTool(client, 'list_items', { botId: cedar.id }, true)
      await callPermissionTool(client, 'show_item', { item: floorItem.uid }, true)
    })
    // A second "Lead Bot": neither is the Lead Bot.
    bots.push(bot('bot-double', 'lead  bot', createOrcaSessionId(randomUUID)))
    await asChat(leadHome, leadToken, async (client) => {
      await callPermissionTool(client, 'list_all_bot_items', {}, true)
      expect(titles(await callPermissionTool(client, 'list_items'))).toEqual(['Lead plan'])
    })
    bots.pop()

    // The owner's Items tab asks which bots to merge; a bot cannot, and another bot merges none.
    const merged = BOT_ITEMS_METHODS.find((method) => method.name === 'bots.items.owner.merged')!
    const asOwner = (botId: string, caller: unknown) =>
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handler reads only these.
      (merged.handler as (params: unknown, context: never) => Promise<unknown>)({ botId }, {
        runtime,
        caller
      } as never)
    expect(await asOwner(lead.id, { kind: 'desktop' })).toEqual({ botIds: [lead.id, cedar.id] })
    expect(await asOwner(cedar.id, { kind: 'desktop' })).toEqual({ botIds: [] })
    await expect(asOwner(lead.id, { kind: 'local-cli' })).rejects.toThrow()
  } finally {
    botToolRelay.close()
    setStructuredAgentSessionHost(null)
    await fixture?.close()
    itemWorker.dispose()
    closeBotsDbStores()
    db.close()
    vi.restoreAllMocks()
  }
}, 60_000)
