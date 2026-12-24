import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { expect, it, vi } from 'vitest'
import {
  BOT_TOOLS_TOKEN_ENV,
  ORCA_AGENT_SESSION_ID_ENV
} from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { RuntimeClient } from '../../runtime/client'
import { registerGoogleSetupTools } from './google-setup-tools'

it('pins bot Google setup reads and writes to its Home, run revision and human answer', async () => {
  vi.stubEnv(ORCA_AGENT_SESSION_ID_ENV, 'fixture-home')
  vi.stubEnv(BOT_TOOLS_TOKEN_ENV, 'fixture-bot-grant')
  let capable = false
  let approve = false
  const writes: unknown[] = []
  const runtime = new RuntimeClient('unused', 5000, null, null)
  const call = vi.spyOn(runtime, 'call').mockImplementation(async (method, params, options) => {
    if (method === 'status.get') {
      return {
        id: 'fixture',
        ok: true,
        _meta: { runtimeId: 'fixture-host' },
        result: { capabilities: capable ? ['google.setup-scoped-mcp.v1'] : [] }
      }
    }
    expect(options?.preflightRuntimeId).toBe('fixture-host')
    expect(params).toMatchObject({
      callerSessionId: 'fixture-home',
      botToken: 'fixture-bot-grant',
      requireCallerHome: true
    })
    if (method === 'bots.googleSetup.write') {
      writes.push(params)
    } else {
      expect(method).toBe('bots.googleSetup.read')
    }
    return {
      id: 'fixture',
      ok: true,
      _meta: { runtimeId: 'fixture-host' },
      result: { run: { id: 'run-1', revision: 7, state: 'done', steps: [] } }
    }
  })
  const server = new McpServer({ name: 'google-setup-test', version: '1.0.0' })
  registerGoogleSetupTools(server, runtime)
  const client = new Client(
    { name: 'google-setup-client', version: '1.0.0' },
    { capabilities: { elicitation: { form: {} } } }
  )
  client.setRequestHandler(ElicitRequestSchema, () =>
    approve ? { action: 'accept', content: { decision: 'confirm' } } : { action: 'decline' }
  )
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  await client.connect(clientSide)
  const invoke = (name: string, args: Record<string, unknown> = {}) =>
    client.callTool({ name, arguments: args })
  try {
    expect((await invoke('get_google_setup')).isError).toBe(true)
    capable = true
    const current = await invoke('get_google_setup')
    expect(current).toMatchObject({
      content: [{ text: expect.stringContaining('"revision":7') }]
    })
    expect(
      (await invoke('set_google_setup_step', { step: 'connect', status: 'done' })).isError
    ).toBe(true)
    expect(writes).toEqual([])
    const answer = {
      card: 'path',
      values: ['existing'],
      expectedRevision: 7
    }
    expect((await invoke('record_google_setup_answer', answer)).isError).toBe(true)
    expect(writes).toEqual([])
    approve = true
    expect((await invoke('record_google_setup_answer', answer)).isError).not.toBe(true)
    expect(writes).toEqual([
      {
        callerSessionId: 'fixture-home',
        botToken: 'fixture-bot-grant',
        requireCallerHome: true,
        expectedRevision: 7,
        change: { action: 'answer', card: 'path', values: ['existing'] }
      }
    ])
  } finally {
    await client.close()
    await server.close()
    call.mockRestore()
    vi.unstubAllEnvs()
  }
})
