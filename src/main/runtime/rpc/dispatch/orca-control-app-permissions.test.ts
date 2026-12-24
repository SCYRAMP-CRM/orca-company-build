import './testing/unused-default-rpc-methods.test-fixture'
import * as processHost from '@orca/process-host'
import { afterEach, expect, it, vi } from 'vitest'
import { agentSessionConversationView } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { makeTestBot } from '../../../bots/bot.test-fixture'
import { botToolRelay } from '../../../bots/tool-relay/bot-tool-relay'
import { setStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { agentSessionRecordFixture } from '../../../native-chat/testing/agent-session-record-test-fixture'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import { defineMethod } from '../core'
import { BOT_CONNECTOR_OFFER_METHOD } from '../methods/bots-connector-offer'
import { CLIENT_UI_METHODS } from '../methods/client-state/client-ui'
import { TAILSCALE_DEVICE_METHODS } from '../methods/host-management/tailscale-devices'
import {
  callPermissionTool,
  connectPermissionClient,
  loadPermissionMcp,
  startPermissionFixture
} from './testing/orca-control-mcp.test-fixture'

afterEach(() => {
  vi.restoreAllMocks()
})

it('allows host settings and device inventory only through their scoped app tools', async () => {
  const runtime = new OrcaRuntimeService()
  let machineName = 'Synthetic host'
  vi.spyOn(runtime, 'updateClientSettings').mockImplementation(async (changes) => {
    machineName = changes.machineName ?? machineName
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: This fixture stores only the setting under test.
    return { machineName } as never
  })
  let inventoryReads = 0
  vi.spyOn(processHost, 'runProcess').mockImplementation(async ({ program, args }) => {
    expect(program).toMatch(/^tailscale(?:\.exe)?$/)
    expect(args).toEqual(['status', '--json'])
    inventoryReads++
    return {
      code: 0,
      signal: null,
      stderr: '',
      timedOut: false,
      stdout: JSON.stringify({
        BackendState: 'Running',
        Self: {
          HostName: 'Synthetic host',
          OS: 'windows',
          Online: true,
          PublicKey: 'synthetic-key'
        },
        Peer: { ignored: { HostName: 'Offline', Online: false } }
      })
    }
  })
  const host = await startPermissionFixture(runtime, [
    ...CLIENT_UI_METHODS,
    ...TAILSCALE_DEVICE_METHODS,
    defineMethod({
      name: 'status.get',
      permission: 'workspace',
      share: 'not-shared',
      params: null,
      handler: () => ({ machineName, capabilities: [] })
    })
  ])
  const { createOrcaControlMcp } = await loadPermissionMcp()
  const owner = createOrcaControlMcp(host.runtimeClient(), 'owner')
  const bot = createOrcaControlMcp(host.runtimeClient(), 'bot')
  try {
    const user = await connectPermissionClient(owner)
    const agent = await connectPermissionClient(bot)
    const ownerOnly = [
      'get_app_settings',
      'get_runtime_details',
      'list_configured_mcp_servers',
      'list_connected_services',
      'list_tailscale_devices',
      'update_app_settings'
    ]
    const botOnly = ['list_bot_connected_services', 'offer_service_connection']
    const ownerNames = (await user.listTools()).tools.map(({ name }) => name)
    const botNames = (await agent.listTools()).tools.map(({ name }) => name)
    expect(ownerNames).toEqual(expect.arrayContaining(ownerOnly))
    expect(botNames).toEqual(expect.arrayContaining(botOnly))
    expect(ownerNames.filter((name) => botOnly.includes(name))).toEqual([])
    expect(botNames.filter((name) => ownerOnly.includes(name))).toEqual([])
    expect(await callPermissionTool(user, 'list_tailscale_devices')).toEqual({
      devices: [{ name: 'Synthetic host', os: 'windows', isOrcaHost: true }]
    })

    const changes = { machineName: 'New name' }
    await expect(
      user.callTool({ name: 'update_app_settings', arguments: { changes } })
    ).resolves.toMatchObject({ isError: true })
    expect(machineName).toBe('Synthetic host')
    expect(
      await callPermissionTool(user, 'update_app_settings', { changes, confirm: true })
    ).toEqual({ settings: { machineName: 'New name' } })

    await expect(
      agent.callTool({
        name: 'update_app_settings',
        arguments: { changes: { machineName: 'Foreign name' }, confirm: true }
      })
    ).resolves.toMatchObject({ isError: true })
    await expect(
      agent.callTool({ name: 'list_tailscale_devices', arguments: {} })
    ).resolves.toMatchObject({ isError: true })
    expect(machineName).toBe('New name')
    expect(inventoryReads).toBe(1)
  } finally {
    await owner.close()
    await bot.close()
    await host.close()
  }
})

it('allows a Connect card in the caller bot workspace and refuses a different bot workspace', async () => {
  const runtime = new OrcaRuntimeService()
  const db = new OrchestrationDb(':memory:')
  runtime.setOrchestrationDb(db)
  const ownChat = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const foreignChat = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const own = makeTestBot({
    id: 'mcp-test-own',
    folderWorkspaceId: 'home-a',
    chatSessionId: ownChat
  })
  const foreign = makeTestBot({
    id: 'mcp-test-foreign',
    folderWorkspaceId: 'home-b',
    chatSessionId: foreignChat
  })
  const records = new Map(
    [own, foreign].map((bot) => {
      const sessionId = bot === own ? ownChat : foreignChat
      return [
        sessionId,
        agentSessionRecordFixture({
          sessionId,
          location: { workspaceId: folderWorkspaceKey(bot.folderWorkspaceId) }
        })
      ]
    })
  )
  const conversations = new Map(
    [...records].map(([id, record]) => [id, agentSessionConversationView(record)])
  )
  const appended: string[] = []
  vi.spyOn(runtime.bots, 'assertEnabled').mockReturnValue(undefined)
  vi.spyOn(runtime.bots, 'enabled').mockReturnValue(true)
  vi.spyOn(runtime.bots, 'list').mockReturnValue([own, foreign])
  vi.spyOn(runtime, 'ensureStructuredAgentSessionHost').mockResolvedValue()
  setStructuredAgentSessionHost(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Caller admission reads persisted conversation records and the offer handler uses the synthetic card journal.
    {
      deps: {
        store: {
          getConversation: (id: string) => conversations.get(id) ?? null,
          listConversations: () => [...conversations.values()],
          requireWritableRecord: (id: string) => records.get(id),
          getVisibleSessionTabIndex: () => ({ present: false, sessionIds: [] })
        }
      },
      captureAgentStartDestination: async (id: string) => ({ sessionId: id }),
      appendAgentStart: async ({ sessionId }: { sessionId: string }) => {
        appended.push(sessionId)
        return true
      }
    } as never
  )
  const host = await startPermissionFixture(runtime, [BOT_CONNECTOR_OFFER_METHOD])
  const { createOrcaControlMcp } = await loadPermissionMcp()
  let server: ReturnType<typeof createOrcaControlMcp> | undefined
  try {
    const { token } = await botToolRelay.grant(own.id, {})
    vi.stubEnv('ORCA_BOT_TOOLS_TOKEN', token)
    vi.stubEnv('ORCA_AGENT_SESSION_ID', ownChat)
    server = createOrcaControlMcp(host.runtimeClient(), 'bot')
    const client = await connectPermissionClient(server)
    expect(
      await callPermissionTool(client, 'offer_service_connection', { source: 'github' })
    ).toMatchObject({ offered: true })

    vi.stubEnv('ORCA_AGENT_SESSION_ID', foreignChat)
    expect(
      await callPermissionTool(client, 'offer_service_connection', { source: 'github' }, true)
    ).toMatchObject({ code: 'invalid_argument' })
    expect(appended).toEqual([ownChat])
  } finally {
    botToolRelay.close()
    setStructuredAgentSessionHost(null)
    await server?.close()
    await host.close()
    db.close()
  }
})
