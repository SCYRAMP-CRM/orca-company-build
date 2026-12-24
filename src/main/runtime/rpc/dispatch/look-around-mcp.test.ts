import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { expect, it } from 'vitest'
import { makeTestBotItem } from '../../../../shared/bots/bot-item.test-fixture'
import type { RuntimeRpcSuccess } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { beginRun, EMPTY_BOT_LOOK, endRun } from '../../../bots/bot-look-around-state'
import { lookAroundIdleItemFacts, lookAroundPrompt } from '../../../bots/bot-look-around-prompt'
import { claudeReadOnlyOptions } from '../../../claude/claude-structured-read-only-options'
import { issueLookAroundCaller } from '../../../mcp-servers/look-around-caller-grants'
import { sharedToolProcessCaller } from '../../agent-session/environment/shared-tool-process-callers'
import type { RpcContext } from '../core'
import { BOT_LOOK_AROUND_MCP_METHOD } from '../methods/bots-look-around-mcp'

async function loadLookAroundMcp(): Promise<{
  createLookAroundMcp(
    client: { call<T>(method: string, params?: unknown): Promise<RuntimeRpcSuccess<T>> },
    caller: { sessionId: string; token: string }
  ): Promise<{ server: McpServer; check: () => Promise<void> }>
  admittedStdioTransport(transport: Transport, admission: { check(): Promise<void> }): Transport
}> {
  // Keep the CLI entry points outside the composite Node project.
  const registration = '../../../../cli/mcp/orca-control/look-around-server'
  const admission = '../../../../cli/mcp/orca-control/admission'
  return { ...(await import(registration)), ...(await import(admission)) }
}

it('bounds discovery and both operations to a live Look around launch', async () => {
  const { createLookAroundMcp, admittedStdioTransport } = await loadLookAroundMcp()
  const botId = 'bot-a'
  const sessionId = 'scheduled-look'
  let state = beginRun(EMPTY_BOT_LOOK, sessionId, 1)
  const grant = issueLookAroundCaller({ botId, sessionId }, () => true)
  const item = makeTestBotItem(5)
  const fixtureItems = [
    { uid: item.uid, number: item.number, ownerBotId: botId },
    { uid: 'uid-9', number: 9, ownerBotId: 'bot-b' }
  ]
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The fixture supplies only item reads and the Suggestions store.
  const runtime = {
    bots: { enabled: () => true, list: () => [{ id: botId }] },
    lookAround: {
      get: () => state,
      update: (
        _id: string,
        change: (s: typeof state) => { state: typeof state; result: unknown }
      ) => {
        const next = change(state)
        state = next.state
        return next.result
      }
    },
    botItems: {
      store: () => ({
        byNumber: async (number: number) => fixtureItems.find((entry) => entry.number === number),
        get: async (uid: string) => fixtureItems.find((entry) => entry.uid === uid)
      }),
      showView: async () => ({ item, events: [] })
    }
  } as unknown as RpcContext['runtime']
  const method = BOT_LOOK_AROUND_MCP_METHOD
  const context: RpcContext = { runtime, caller: { kind: 'local-cli' } }
  const client = {
    async call<TResult>(name: string, params?: unknown) {
      expect(name).toBe('bots.lookAround.tool')
      const result = await method.handler(method.params.parse(params), context)
      return {
        ok: true as const,
        id: 'fixture-request',
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: RuntimeClient supplies the asserted type at its RPC boundary.
        result: result as TResult,
        _meta: { runtimeId: 'fixture' }
      }
    }
  }

  const { server, check } = await createLookAroundMcp(client, { sessionId, token: grant.token })
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair()
  const mcp = new Client({ name: 'look-around-test', version: '1.0.0' })
  await server.connect(admittedStdioTransport(serverSide, { check }))
  await mcp.connect(clientSide)
  try {
    expect(sharedToolProcessCaller(grant.token)).toBeNull()
    await expect(createLookAroundMcp(client, { sessionId, token: '' })).rejects.toThrow()
    await expect(
      createLookAroundMcp(client, { sessionId: 'another-look', token: grant.token })
    ).rejects.toThrow('live run grant')
    await expect(
      method.handler(
        { sessionId, token: grant.token, operation: 'check' },
        { runtime, caller: { kind: 'paired-device', deviceId: 'teammate' } }
      )
    ).rejects.toThrow('live run grant')
    const { tools } = await mcp.listTools()
    expect(tools.map((tool) => tool.name)).toEqual(['show_item', 'suggest_bot_action'])
    expect(tools[0]?.inputSchema).toMatchObject({
      type: 'object',
      required: ['item'],
      additionalProperties: false
    })
    expect(tools[1]?.inputSchema).toMatchObject({
      type: 'object',
      required: ['title', 'why', 'ask'],
      additionalProperties: false
    })
    const call = (name: string, args: Record<string, unknown>) =>
      mcp.callTool({ name, arguments: args })
    await expect(call('show_item', { item: '5' })).resolves.toMatchObject({
      content: [{ type: 'text', text: expect.stringContaining('"number":5') }]
    })
    for (const args of [{ item: '9' }, { item: 'uid-9' }, { item: '5', botId: 'bot-b' }]) {
      await expect(call('show_item', args)).resolves.toMatchObject({ isError: true })
    }
    for (const name of ['add_item', 'start_suggestion', 'list_bot_connected_services', 'shell']) {
      await expect(call(name, {})).resolves.toMatchObject({ isError: true })
    }
    const input = { title: "Review Jamie's item", why: 'It is ready.', ask: 'I will open it.' }
    for (let index = 0; index < 5; index++) {
      await expect(
        call('suggest_bot_action', { ...input, title: `${input.title} ${index}` })
      ).resolves.toMatchObject({
        content: [{ type: 'text', text: expect.stringContaining('"suggestion"') }]
      })
    }
    await expect(call('suggest_bot_action', input)).resolves.toMatchObject({ isError: true })
    expect(state.suggestions.map(({ runSessionId, status }) => [runSessionId, status])).toEqual(
      Array.from({ length: 5 }, () => [sessionId, 'open'])
    )
    state = endRun(state, sessionId, 2)
    await expect(mcp.listTools()).rejects.toThrow('authorization expired')
    await expect(call('show_item', { item: '5' })).rejects.toThrow('authorization expired')
    state = beginRun(EMPTY_BOT_LOOK, sessionId, 3)
    grant.revoke()
    await expect(mcp.listTools()).rejects.toThrow('authorization expired')
  } finally {
    grant.revoke()
    await mcp.close()
    await server.close()
  }
})

it('exposes native tool directions without CLI recipes in Look around prompts', () => {
  const prompt = [
    lookAroundPrompt({ focus: '', history: { open: [], started: [], dismissed: [] } }),
    lookAroundIdleItemFacts([makeTestBotItem(5)])
  ].join('\n')
  expect(prompt).toContain('`show_item`')
  expect(prompt).toContain('`suggest_bot_action`')
  expect(prompt).not.toMatch(
    /\b(?:orca|gh|git)\s+(?:bot|worktree|pr|log)|ORCA_CLI_COMMAND|\s--\w|2>&1|escalated permissions/
  )
  expect(claudeReadOnlyOptions('look-around')).toMatchObject({
    tools: [],
    strictMcpConfig: true,
    allowedTools: ['mcp__orca-look-around__show_item', 'mcp__orca-look-around__suggest_bot_action']
  })
})
