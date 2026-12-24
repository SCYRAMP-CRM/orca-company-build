import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  BOT_TOOLS_TOKEN_ENV,
  ORCA_AGENT_SESSION_ID_ENV
} from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { registerControlTools } from './control-tools'

const sessionId = 'test-orca-session'
const ownBot = 'bot-own'
const otherBot = 'bot-other'
const mcpClients: Client[] = []
const mcpServers: McpServer[] = []

afterEach(async () => {
  await Promise.all(mcpClients.splice(0).map((client) => client.close()))
  await Promise.all(mcpServers.splice(0).map((server) => server.close()))
  vi.unstubAllEnvs()
})

async function connect({
  bot = false,
  missingBotToken = false,
  remote = false,
  session = sessionId
}: { bot?: boolean; missingBotToken?: boolean; remote?: boolean; session?: string } = {}) {
  vi.stubEnv(ORCA_AGENT_SESSION_ID_ENV, session)
  vi.stubEnv(BOT_TOOLS_TOKEN_ENV, bot && !missingBotToken ? 'bot-token-fixture' : undefined)
  vi.stubEnv('ORCA_TERMINAL_HANDLE', undefined)
  const runtime = new RuntimeClient(undefined, undefined, null, remote ? 'test-server' : null)
  const call = vi.spyOn(runtime, 'call')
  const server = new McpServer({ name: 'control-tools-test', version: '1.0.0' })
  const client = new Client({ name: 'control-tools-test', version: '1.0.0' })
  mcpClients.push(client)
  mcpServers.push(server)
  registerControlTools(server, runtime, bot ? 'bot' : 'owner')
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  return { call, client }
}

function ok(result: unknown) {
  return { id: 'fixture', ok: true as const, result, _meta: { runtimeId: 'test-runtime' } }
}

describe('Orca work coordination MCP', () => {
  it('binds item reads and writes to the caller and rejects a forged actor before storage', async () => {
    const { call, client } = await connect({ bot: true })
    const persisted: { number: number; title: string }[] = []
    call.mockImplementation(async (method, params) => {
      if (
        method === 'bots.items.add' &&
        params &&
        typeof params === 'object' &&
        'title' in params &&
        typeof params.title === 'string' &&
        'callerSessionId' in params &&
        params.callerSessionId === sessionId
      ) {
        const item = { number: persisted.length + 1, title: params.title }
        persisted.push(item)
        return ok({ item })
      }
      if (
        method === 'bots.items.list' &&
        params &&
        typeof params === 'object' &&
        'callerSessionId' in params &&
        params.callerSessionId === sessionId
      ) {
        return ok({ items: persisted })
      }
      throw new RuntimeClientError('permission_denied', 'Fixture caller does not own this item.')
    })
    const created = await client.callTool({
      name: 'add_item',
      arguments: { title: 'Update the lease docs' }
    })
    expect(created).toMatchObject({
      content: [{ type: 'text', text: '{"item":{"number":1,"title":"Update the lease docs"}}' }]
    })
    const forbidden = await client.callTool({
      name: 'add_item',
      arguments: { title: 'Forged', callerSessionId: 'another-session' }
    })
    expect(forbidden.isError).toBe(true)
    const listed = await client.callTool({ name: 'list_items', arguments: {} })
    expect(listed).toMatchObject({
      content: [{ type: 'text', text: '{"items":[{"number":1,"title":"Update the lease docs"}]}' }]
    })
  })

  it('keeps user-only workspace and bot settings out of bot discovery and denies cross-bot writes', async () => {
    const { call, client } = await connect({ bot: true })
    call.mockImplementation(async (method) => {
      if (method === 'bots.roster') {
        return ok({ bots: [{ id: ownBot, self: true }] })
      }
      if (method === 'automation.show') {
        return ok({ automation: { id: 'foreign-automation', bot: { botId: otherBot } } })
      }
      if (method === 'bots.work.list') {
        return ok({ items: [{ dispatchId: 'owned-dispatch' }] })
      }
      throw new Error(`Unexpected mutation ${method}`)
    })
    const names = (await client.listTools()).tools.map((tool) => tool.name)
    expect(names).toContain('start_worker')
    expect(names).toContain('get_dispatch_brief')
    expect(names).not.toContain('remove_workspace')
    expect(names).not.toContain('set_bot_model')
    expect(names).not.toContain('abandon_worker')
    const automation = await client.callTool({
      name: 'update_automation',
      arguments: { id: 'foreign-automation', enabled: false }
    })
    const worker = await client.callTool({
      name: 'stop_worker',
      arguments: { dispatch: 'foreign-dispatch' }
    })
    expect(automation).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: expect.stringContaining('permission_denied') }]
    })
    expect(worker).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: expect.stringContaining('permission_denied') }]
    })
  })

  it('carries the automation owner from discovery to the update and surfaces owner conflicts', async () => {
    const { call, client } = await connect()
    const owner = { selector: { kind: 'self' }, generation: 7 }
    call.mockImplementation(async (method, params) => {
      if (method === 'automation.show') {
        return ok({
          automation: { id: 'scheduled', enabled: true, workspaceMode: 'existing' },
          owner
        })
      }
      if (method === 'automation.update') {
        expect(params).toMatchObject({
          id: 'scheduled',
          expectedOwner: owner,
          updates: { enabled: false }
        })
        throw new RuntimeClientError(
          'automation_owner_changed',
          'The automation moved to another host.'
        )
      }
      throw new Error('Unexpected RPC')
    })
    const result = await client.callTool({
      name: 'update_automation',
      arguments: { id: 'scheduled', enabled: false }
    })
    expect(result).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: expect.stringContaining('automation_owner_changed') }]
    })
  })

  it('routes a deadline-only reminder to the calling bot chat', async () => {
    const { call, client } = await connect({ bot: true })
    const reminder = { by: 1_900_000_000_000 }
    call.mockImplementation(async (method, params) => {
      if (method === 'bots.roster') {
        return ok({ bots: [{ id: ownBot, self: true }] })
      }
      if (method === 'bots.list') {
        return ok({
          bots: [{ id: ownBot, name: 'Fixture bot', agent: 'codex' }],
          threadReplies: false
        })
      }
      if (method === 'automation.create' && params && typeof params === 'object') {
        expect(params).toMatchObject({
          callerSessionId: sessionId,
          botToken: 'bot-token-fixture',
          runsInDefault: true,
          bot: { botId: ownBot, runsIn: 'chat', resultsTo: 'chat' },
          once: reminder
        })
        return ok({ automation: { id: 'reminder', ...params } })
      }
      throw new Error('Unexpected RPC')
    })
    const result = await client.callTool({
      name: 'create_automation',
      arguments: {
        name: 'Reminder',
        prompt: 'Check the build',
        bot: { botId: ownBot },
        once: reminder
      }
    })
    expect(result.isError).toBeUndefined()
    expect(result).toMatchObject({
      content: [{ type: 'text', text: expect.stringContaining('"id":"reminder"') }]
    })
  })

  it('refuses bot automation reads and writes without an admitted bot credential', async () => {
    const { call, client } = await connect({ bot: true, missingBotToken: true })
    for (const [name, args] of [
      ['list_automations', {}],
      ['update_automation', { id: 'someone-elses-automation', enabled: false }]
    ] as const) {
      const result = await client.callTool({ name, arguments: args })
      expect(result).toMatchObject({
        isError: true,
        content: [{ type: 'text', text: expect.stringContaining('permission_denied') }]
      })
    }
    expect(call).not.toHaveBeenCalled()
  })

  it('rejects remote use of bot identity and returns host worker-scope denials', async () => {
    const remote = await connect({ bot: true, remote: true })
    const denied = await remote.client.callTool({
      name: 'comment_on_item',
      arguments: { item: '1', text: 'Status' }
    })
    expect(denied).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: expect.stringContaining('permission_denied') }]
    })
    expect(remote.call).not.toHaveBeenCalled()

    const local = await connect()
    local.call.mockRejectedValue(
      new RuntimeClientError('dispatch_fenced', 'The worker no longer owns this dispatch.')
    )
    const report = await local.client.callTool({
      name: 'finish_worker',
      arguments: {
        taskId: 'task-1',
        dispatchId: 'dispatch-1',
        outcome: 'succeeded',
        body: 'Task finished.'
      }
    })
    expect(report).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: expect.stringContaining('dispatch_fenced') }]
    })
  })
})
