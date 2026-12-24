import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { afterEach, expect, it, vi } from 'vitest'
import {
  ORCA_AGENT_SESSION_ID_ENV,
  BOT_TOOLS_TOKEN_ENV
} from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { registerArtifactSetupTools } from './artifact-setup-tools'
import type { ControlPrincipal } from './control-caller'
import { registerConnectorTools } from './connector-tools'

const owner = 'owner'
const bot = 'bot'
const session = 'fixture-chat'
const token = 'fixture-bot-token'
const writeId = '2a4ae439-03fe-4bbc-9e78-95e764c96fbe'
const ok = (result: unknown) => ({
  ok: true as const,
  id: 'fixture',
  _meta: { runtimeId: 'host' },
  result
})

async function connect(
  principal: ControlPrincipal,
  run: (client: Client, runtime: RuntimeClient) => Promise<void>
) {
  vi.stubEnv(ORCA_AGENT_SESSION_ID_ENV, session)
  vi.stubEnv(BOT_TOOLS_TOKEN_ENV, principal === 'bot' ? token : undefined)
  const server = new McpServer({ name: 'connector-fixture', version: '1.0.0' })
  const client = new Client({ name: 'connector-fixture', version: '1.0.0' })
  const runtime = new RuntimeClient('unused', 5_000, null, null)
  registerConnectorTools(server, runtime, principal)
  registerArtifactSetupTools(server, runtime, principal)
  const [clientWire, serverWire] = InMemoryTransport.createLinkedPair()
  await server.connect(serverWire)
  await client.connect(clientWire)
  try {
    await run(client, runtime)
  } finally {
    await client.close()
    await server.close()
  }
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args })
  const content = result.content
  const first: unknown = Array.isArray(content) ? content[0] : undefined
  if (!first || typeof first !== 'object' || !('text' in first) || typeof first.text !== 'string') {
    throw new Error('Fixture tool did not return text.')
  }
  return { failed: result.isError === true, text: first.text }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it('refuses Jira browse URLs from the wrong context path and verifies the transition before writing', async () => {
  await connect(owner, async (client, runtime) => {
    const writes: unknown[] = []
    vi.spyOn(runtime, 'call').mockImplementation(async (method, params, options) => {
      if (method === 'status.get') {
        return ok({ capabilities: ['jira.agent-access.v1'] })
      }
      expect(options?.preflightRuntimeId).toBe('host')
      if (method === 'jira.status') {
        return ok({
          sites: [
            { id: 'site-a', siteUrl: 'https://jira.fixture.invalid/one' },
            { id: 'site-b', siteUrl: 'https://jira.fixture.invalid/two' }
          ]
        })
      }
      if (method === 'jira.listTransitions') {
        expect(params).toEqual({ key: 'APP-1', siteId: 'site-a', strict: true })
        return ok([{ id: '22' }])
      }
      if (method === 'jira.updateIssue') {
        writes.push(params)
        return ok({ ok: true })
      }
      throw new Error('Unexpected runtime method in Jira fixture.')
    })
    const transition = (key: string, transitionId: string) =>
      call(client, 'transition_jira_issue', {
        key,
        siteId: 'site-a',
        transitionId,
        fields: { resolution: { id: '1' } }
      })
    expect((await transition('https://jira.fixture.invalid/two/browse/APP-1', '22')).failed).toBe(
      true
    )
    expect((await transition('https://jira.fixture.invalid/one/browse/APP-1', '33')).failed).toBe(
      true
    )
    expect(writes).toEqual([])
    expect((await transition('https://jira.fixture.invalid/one/browse/app-1', '22')).failed).toBe(
      false
    )
    expect(writes).toEqual([
      {
        key: 'APP-1',
        siteId: 'site-a',
        updates: { transitionId: '22', transitionFields: { resolution: { id: '1' } } }
      }
    ])
  })
})

it('keeps an unconfirmed Linear comment pinned to its caller, exact workspace and replay ID', async () => {
  await connect(bot, async (client, runtime) => {
    const intents: unknown[] = []
    vi.spyOn(runtime, 'call').mockImplementation(async (method, params) => {
      expect(method).toBe('linear.issueAddComment')
      intents.push(params)
      if (intents.length === 1) {
        throw new RuntimeClientError(
          'linear_write_unconfirmed',
          'Linear may have applied the write.',
          {
            writeId,
            workspaceId: 'linear-workspace-1',
            issueIdentifier: 'APP-8',
            nextSteps: ['orca linear comment add'],
            body: 'private fixture text'
          }
        )
      }
      return ok({ id: 'comment-id' })
    })
    const target = {
      input: 'APP-8',
      workspaceId: 'linear-workspace-1',
      body: 'private fixture text'
    }
    const forged = await call(client, 'add_linear_issue_comment', {
      ...target,
      callerSessionId: 'other-session'
    })
    expect(forged.failed).toBe(true)
    expect(intents).toEqual([])
    const failed = await call(client, 'add_linear_issue_comment', target)
    expect(failed.failed).toBe(true)
    expect(JSON.parse(failed.text)).toEqual({
      code: 'linear_write_unconfirmed',
      message: 'Linear may have applied the write.',
      linearWriteReplay: { writeId, workspaceId: 'linear-workspace-1', issueIdentifier: 'APP-8' }
    })
    expect((await call(client, 'add_linear_issue_comment', { ...target, writeId })).failed).toBe(
      false
    )
    expect(intents).toEqual([
      { ...target, callerSessionId: session },
      { ...target, callerSessionId: session, writeId }
    ])
  })
})

it('refuses a bot Google write on a host without account scoping and never accepts injected identity as input', async () => {
  await connect(bot, async (client, runtime) => {
    let scoped = false
    const requested: unknown[] = []
    vi.spyOn(runtime, 'call').mockImplementation(async (method, params, options) => {
      if (method === 'status.get') {
        return ok({
          capabilities: scoped
            ? ['google.connect.v1', 'google.botAccounts.v1']
            : ['google.connect.v1']
        })
      }
      expect(method).toBe('google.gmail.send')
      expect(options?.preflightRuntimeId).toBe('host')
      requested.push(params)
      return ok({ sent: true })
    })
    const draft = { account: 'sender@example.test', ref: 'gmail:draft:r1' }
    expect((await call(client, 'send_gmail_draft', draft)).failed).toBe(true)
    scoped = true
    expect(
      (await call(client, 'send_gmail_draft', { ...draft, botToken: 'foreign-grant' })).failed
    ).toBe(true)
    expect(requested).toEqual([])
    const separateApp = await call(client, 'start_google_setup', { newApp: true })
    expect(separateApp.failed).toBe(true)
    expect(JSON.parse(separateApp.text)).toMatchObject({ code: 'incompatible_runtime' })
    expect(requested).toEqual([])
    expect((await call(client, 'send_gmail_draft', draft)).failed).toBe(false)
    expect(requested).toEqual([{ ...draft, callerSessionId: session, botToken: token }])
  })
})

it('uses one exact Slack thread and a generated post ID and rejects an ambiguous name', async () => {
  await connect(bot, async (client, runtime) => {
    const requests: unknown[] = []
    vi.spyOn(runtime, 'call').mockImplementation(async (method, params) => {
      expect(method).toBe('connector.act')
      requests.push(params)
      return ok({ ok: true, result: { url: 'https://fixture.invalid/message' } })
    })
    const ref = 'slack:T1:C1:1777777777.000001'
    expect(
      (await call(client, 'post_slack_message', { ref: '#general', text: 'Fixture' })).failed
    ).toBe(true)
    expect(requests).toEqual([])
    expect((await call(client, 'post_slack_message', { ref, text: 'Fixture' })).failed).toBe(false)
    expect(requests).toEqual([
      {
        ref,
        sessionId: session,
        verb: 'post',
        args: { text: 'Fixture', postId: expect.stringMatching(/^[0-9a-f-]{36}$/) }
      }
    ])
  })
})

it('requests the Composio owner card only for the acting bot and selected hook', async () => {
  await connect(bot, async (client, runtime) => {
    const requests: unknown[] = []
    vi.spyOn(runtime, 'call').mockImplementation(async (method, params, options) => {
      if (method === 'status.get') {
        return ok({ capabilities: ['bots.scoped-setup-mcp.v1'] })
      }
      expect(method).toBe('bots.composio.events')
      expect(options?.preflightRuntimeId).toBe('host')
      requests.push(params)
      return ok({ card: 'events', message: 'Awaiting owner approval.' })
    })
    const options = { hookId: 'hook-1', trigger: 'NEW_MAIL', config: { folder: 'Inbox' } }
    expect(
      (await call(client, 'request_composio_event_setup', { ...options, botId: 'another-bot' }))
        .failed
    ).toBe(true)
    expect(requests).toEqual([])
    expect((await call(client, 'request_composio_event_setup', options)).failed).toBe(false)
    expect(requests).toEqual([
      {
        callerSessionId: session,
        botToken: token,
        hookId: 'hook-1',
        trigger: 'NEW_MAIL',
        config: '{"folder":"Inbox"}'
      }
    ])
  })
})
