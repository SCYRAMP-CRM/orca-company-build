import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  BOT_TOOLS_TOKEN_ENV,
  ORCA_AGENT_SESSION_ID_ENV
} from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { GOOGLE_CONNECT_RUNTIME_CAPABILITY } from '../../../shared/google/google-connect-types'
import { RuntimeClientError, type RuntimeCallOptions } from '../../runtime/connection/types'
import type { AppRuntime } from './app-runtime'
import { registerAppTools } from './app-tools'

type Reply = (params: unknown) => unknown

async function connectAppTools(
  replies: Record<string, Reply>,
  principal: 'owner' | 'bot' = 'owner',
  isRemote = false
) {
  const call = vi.fn((method: string, params?: unknown, _options?: RuntimeCallOptions) => {
    const reply = replies[method]
    if (!reply) {
      throw new Error('Unexpected runtime method')
    }
    return { id: 'request', ok: true, result: reply(params), _meta: { runtimeId: 'test-host' } }
  })
  // The fake transport supplies the method's result, just as RuntimeClient.call relies on the host.
  const runtime: AppRuntime = {
    isRemote,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Test replies match the RPCs their cases invoke.
    call: (async (...args) => call(...args)) as AppRuntime['call']
  }
  const server = new McpServer({ name: 'app-tools-test', version: '1.0.0' })
  registerAppTools(server, runtime, principal)
  const client = new Client({ name: 'app-tools-test-client', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  onTestFinished(async () => {
    await client.close()
    await server.close()
  })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  return {
    client,
    call,
    async invoke(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args })
      const entry = Array.isArray(result.content) ? result.content[0] : undefined
      if (entry?.type !== 'text') {
        throw new Error('Expected one text result')
      }
      const payload: unknown = entry.text.startsWith('{') ? JSON.parse(entry.text) : entry.text
      return { isError: result.isError === true, payload }
    }
  }
}

beforeEach(() => {
  vi.stubEnv(BOT_TOOLS_TOKEN_ENV, undefined)
  vi.stubEnv(ORCA_AGENT_SESSION_ID_ENV, undefined)
})

afterEach(() => vi.unstubAllEnvs())

describe('Orca app MCP authorization and projections', () => {
  it('publishes only bot connector tools to bots and keeps the offer in the current chat', async () => {
    vi.stubEnv(BOT_TOOLS_TOKEN_ENV, 'private-grant')
    vi.stubEnv(ORCA_AGENT_SESSION_ID_ENV, 'origin-chat')
    const reply = await connectAppTools(
      {
        'bots.connectors': () => ({
          bot: 'Scout',
          services: [
            { source: 'slack', tool: 'orca slack', actsAs: 'bot', signedIn: true, wakes: true }
          ],
          workspaces: []
        }),
        'bots.connector.offer': (params) => {
          expect(params).toEqual({
            botToken: 'private-grant',
            callerSessionId: 'origin-chat',
            source: 'linear'
          })
          return { offered: true, message: 'Open Orca to connect Linear.', credentials: 'private' }
        }
      },
      'bot'
    )
    expect((await reply.client.listTools()).tools.map(({ name }) => name).sort()).toEqual([
      'list_bot_connected_services',
      'offer_service_connection'
    ])
    expect(
      (
        await reply.invoke('offer_service_connection', {
          source: 'linear',
          callerSessionId: 'other-chat'
        })
      ).isError
    ).toBe(true)
    expect(reply.call).not.toHaveBeenCalled()
    expect(JSON.stringify(await reply.invoke('list_bot_connected_services'))).not.toContain(
      'orca slack'
    )
    expect(await reply.invoke('offer_service_connection', { source: 'linear' })).toEqual({
      isError: false,
      payload: {
        offered: true,
        source: 'linear',
        nextStep:
          'The owner can use the card shown in this chat. Recheck connected services after approval.'
      }
    })

    const remote = await connectAppTools({}, 'bot', true)
    expect(await remote.invoke('list_bot_connected_services')).toMatchObject({
      isError: true,
      payload: { code: 'forbidden' }
    })
    expect(remote.call).not.toHaveBeenCalled()
  })

  it('leaves device disclosure to the selected host and projects its authorized reply', async () => {
    const reply = await connectAppTools({
      'host.tailscale.onlineDevices': () => [
        {
          name: 'Test laptop',
          os: 'windows',
          isOrcaHost: true,
          ip: '100.1.2.3',
          publicKey: 'private'
        }
      ]
    })
    expect(await reply.invoke('list_tailscale_devices')).toEqual({
      isError: false,
      payload: { devices: [{ name: 'Test laptop', os: 'windows', isOrcaHost: true }] }
    })

    vi.stubEnv(BOT_TOOLS_TOKEN_ENV, 'bot-grant')
    reply.call.mockClear()
    expect(await reply.invoke('list_tailscale_devices')).toMatchObject({
      isError: true,
      payload: { code: 'forbidden' }
    })
    expect(reply.call).not.toHaveBeenCalled()
  })

  it.each([
    ['forbidden', 'forbidden'],
    ['method_not_found', 'incompatible_runtime'],
    ['runtime_error', 'tailscale_unavailable']
  ])(
    'reports a device inventory failure (%s) without private diagnostics',
    async (code, expected) => {
      const reply = await connectAppTools({
        'host.tailscale.onlineDevices': () => {
          throw new RuntimeClientError(code, 'private diagnostics', { token: 'private' })
        }
      })
      const result = await reply.invoke('list_tailscale_devices')
      expect(result).toMatchObject({ isError: true, payload: { code: expected } })
      expect(JSON.stringify(result)).not.toContain('private')
    }
  )

  it('requires confirmation, refuses credential settings, and leaves other settings untouched', async () => {
    const reply = await connectAppTools({
      'status.get': () => ({ machineName: 'Old name', capabilities: [] }),
      'settings.update': (params) => {
        expect(params).toEqual({ machineName: 'New name' })
        return { settings: { machineName: 'New name', agentDefaultEnv: { TOKEN: 'private' } } }
      }
    })
    expect((await reply.client.listTools()).tools.map(({ name }) => name).sort()).toEqual([
      'get_app_settings',
      'get_runtime_details',
      'list_configured_mcp_servers',
      'list_connected_services',
      'list_tailscale_devices',
      'update_app_settings'
    ])
    expect(
      (await reply.invoke('update_app_settings', { changes: { machineName: 'New name' } })).isError
    ).toBe(true)
    expect(
      (
        await reply.invoke('update_app_settings', {
          confirm: true,
          changes: { agentDefaultEnv: { TOKEN: 'private' } }
        })
      ).isError
    ).toBe(true)
    expect(reply.call).not.toHaveBeenCalled()
    expect(
      await reply.invoke('update_app_settings', {
        confirm: true,
        changes: { nativeChatQueueFollowUps: true }
      })
    ).toMatchObject({ isError: true, payload: { code: 'incompatible_runtime' } })
    expect(reply.call.mock.calls.map(([method]) => method)).toEqual(['status.get'])
    expect(
      await reply.invoke('update_app_settings', {
        confirm: true,
        changes: { machineName: 'New name' }
      })
    ).toEqual({ isError: false, payload: { settings: { machineName: 'New name' } } })
  })

  it('reports Google capabilities without account IDs, credentials, or external diagnostic URLs', async () => {
    const reply = await connectAppTools({
      'status.get': () => ({ capabilities: [GOOGLE_CONNECT_RUNTIME_CAPABILITY] }),
      'google.status': () => ({
        client: { clientSecret: 'private' },
        defaultAccount: 'private@example.com',
        accounts: [
          {
            email: 'private@example.com',
            status: 'connected',
            services: [
              { service: 'gmail', state: 'ready', detail: 'private', enableUrl: 'private' }
            ]
          }
        ]
      })
    })
    expect(await reply.invoke('list_connected_services', { service: 'google' })).toEqual({
      isError: false,
      payload: {
        services: [
          {
            service: 'google',
            state: 'connected',
            appConfigured: true,
            accounts: [
              {
                state: 'connected',
                isDefault: true,
                capabilities: [{ service: 'gmail', state: 'ready' }]
              }
            ],
            setup: 'Settings > Integrations > Google'
          }
        ]
      }
    })
    expect(await reply.invoke('list_connected_services', { service: 'orca' })).toEqual({
      isError: false,
      payload: { services: [{ service: 'orca', state: 'unsupported' }] }
    })
  })
})
