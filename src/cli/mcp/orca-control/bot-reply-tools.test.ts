import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, it, vi } from 'vitest'
import { ORCA_AGENT_SESSION_ID_ENV } from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { RuntimeClient } from '../../runtime/client'
import { readControlCaller } from './control-caller'
import { registerDispatchTools } from './dispatch-tools'
import { registerBotReplyTools } from './bot-reply-tools'

it('stages only the workspace attachment before delivering the exact staged file to the waking chat', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-reply-test-'))
  const path = join(root, 'fixture.txt')
  const sessionId = 'reply-fixture'
  vi.stubEnv(ORCA_AGENT_SESSION_ID_ENV, sessionId)
  const server = new McpServer({ name: 'reply-test', version: '1.0.0' })
  const client = new Client({ name: 'client-test', version: '1.0.0' })
  try {
    await writeFile(path, 'fixture content')
    const uploads: string[] = []
    vi.stubGlobal('fetch', async (_url: string, options: { body: Blob }) => {
      uploads.push(await options.body.text())
      return new Response(null, { status: 200 })
    })
    const runtime = new RuntimeClient(undefined, undefined, null, null)
    let staged: string | null = null
    let delivered: string[] = []
    const taskSpecs: unknown[] = []
    vi.spyOn(runtime, 'call').mockImplementation(async (method, params) => {
      const ok = (result: unknown) => ({
        ok: true as const,
        id: 'test',
        _meta: { runtimeId: 'test' },
        result
      })
      if (method === 'orchestration.partyLocation') {
        return ok({ location: { kind: 'chat', sessionId, worktreeId: 'worktree-id' } })
      }
      if (method === 'orchestration.taskCreate') {
        taskSpecs.push(params)
        return ok({ task: { id: 'task_fixture' } })
      }
      if (method === 'worktree.show') {
        return ok({ worktree: { path: root, hostId: 'local' } })
      }
      if (
        method !== 'connector.act' ||
        !params ||
        typeof params !== 'object' ||
        !('args' in params)
      ) {
        throw new Error('Unexpected reply operation')
      }
      expect(params).toMatchObject({ sessionId, verb: 'reply' })
      if (params.args && typeof params.args === 'object' && 'upload' in params.args) {
        expect(params.args).toMatchObject({
          stage: true,
          upload: { name: 'fixture.txt', size: 15 }
        })
        staged =
          'postId' in params.args && typeof params.args.postId === 'string'
            ? params.args.postId
            : null
        return ok({ ok: true, result: { upload: { url: 'https://fixture.invalid/upload' } } })
      }
      expect(params.args).toMatchObject({ files: [staged], text: 'Attached.' })
      delivered = uploads.slice()
      return ok({ ok: true, result: { queued: false } })
    })
    const caller = readControlCaller('owner')
    registerBotReplyTools(server, runtime, caller)
    registerDispatchTools(server, runtime, caller)
    const [clientWire, serverWire] = InMemoryTransport.createLinkedPair()
    await server.connect(serverWire)
    await client.connect(clientWire)

    const escape = await client.callTool({
      name: 'reply_as_bot',
      arguments: { text: 'Attached.', files: [join('..', 'outside.txt')] }
    })
    expect(escape.isError).toBe(true)
    expect(staged).toBeNull()
    const reply = await client.callTool({
      name: 'reply_as_bot',
      arguments: { text: 'Attached.', files: ['fixture.txt'] }
    })
    expect(reply.isError).toBeUndefined()
    expect(delivered).toEqual(['fixture content'])

    const fileTask = (specFile: string) =>
      client.callTool({
        name: 'create_dispatch_task',
        arguments: { specFile, run: 'run_fixture', deps: ['task_parent'], parent: 'task_parent' }
      })
    expect((await fileTask('-')).isError).toBe(true)
    expect(taskSpecs).toEqual([])
    expect((await fileTask('fixture.txt')).isError).toBeUndefined()
    expect(taskSpecs).toEqual([
      expect.objectContaining({
        spec: 'fixture content',
        deps: '["task_parent"]',
        parent: 'task_parent',
        run: 'run_fixture'
      })
    ])
  } finally {
    await client.close()
    await server.close()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    await unlink(path).catch(() => {})
    await rmdir(root)
  }
})
