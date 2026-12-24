import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { expect, it, vi } from 'vitest'
import { makeTestBot } from '../bots/bot.test-fixture'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import * as entries from '../worker-threads/worker-thread-entry-path'
import { AgentsWorkerClient } from './agents-worker-client'
import { runtimeAgentsPorts } from './agents-runtime-ports'

it('reserves just the chosen idle chat through host admission and correlates the reply with the persisted assignment', async () => {
  const userData = await mkdtemp(join(tmpdir(), 'orca-quick-agent-'))
  const output = join(userData, 'bots-db-worker-entry.js')
  const chatId = 'home-session'
  const bot = makeTestBot({ id: 'instance-one', folderWorkspaceId: 'home', chatSessionId: chatId })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only this bot catalog is used by the isolated runtime ports below.
  const ports = runtimeAgentsPorts({ bots: { list: () => [bot] } } as unknown as OrcaRuntimeService)
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const settle = Promise.withResolvers<void>()
  let message = ''
  let client: AgentsWorkerClient | undefined
  ports.chats = {
    ...ports.chats,
    rootOf: (id) => id,
    locationOf: () => 'folder:home',
    dispatches: () => [],
    prepareMerge: async () => () => ({
      busy: false,
      throughSessionId: chatId,
      throughSequence: 12
    }),
    send: async (input) => {
      entered.resolve()
      await release.promise
      if (client?.host.held(input.chatId) || !input.beforeDelivery()) {
        throw new Error('The chosen chat did not admit its own delivery.')
      }
      message = input.messageId
      input.admitted?.()
      await settle.promise
    },
    quickReply: async (input) =>
      input.messageId === message && input.afterSequence === 12
        ? {
            status: 'complete',
            reply: { id: 'reply', text: 'Ready', role: 'assistant', createdAt: 1 }
          }
        : { status: 'pending' }
  }
  try {
    await build({
      entryPoints: [resolve('src/main/bots/db-worker/bots-db-worker-entry.ts')],
      outfile: output,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      logLevel: 'silent'
    })
    vi.spyOn(entries, 'resolveWorkerThreadEntryPath').mockReturnValue(output)
    client = new AgentsWorkerClient(ports, {
      userData,
      orgId: 'org',
      roots: { root: join(userData, 'objects'), pendingRoot: join(userData, 'pending') },
      templates: [],
      skills: {}
    })
    const service = client.remote
    const owner = await service.ensureOwnerUser('one', 'Owner')
    const args = { instanceId: bot.id, home: true, text: 'Quick update?', requestKey: 'first' }
    await expect(
      service.quickAsk(owner, { ...args, requestKey: 'unregistered' })
    ).rejects.toMatchObject({
      code: 'not_found'
    })
    expect(client.host.held(chatId)).toBe(false)
    expect(await service.mapLegacy(owner)).toMatchObject({ instancesMapped: 1, issuesMapped: 0 })
    const first = service.quickAsk(owner, args)
    await Promise.race([entered.promise, first])
    expect(client.host.held(chatId)).toBe(true)
    expect(client.host.held('other-chat')).toBe(false)
    expect(await service.quickAsk(owner, { ...args, requestKey: 'second' })).toEqual({
      status: 'busy'
    })
    release.resolve()
    const result = await first
    if (result.status !== 'assigned') {
      throw new Error('Expected assignment.')
    }
    expect(client.host.held(chatId)).toBe(false)
    settle.resolve()
    expect(await service.quickAsk(owner, args)).toEqual(result)
    const status = await service.quickStatus(owner, {
      instanceId: bot.id,
      assignmentId: result.assignmentId
    })
    expect(status).toMatchObject({ status: 'complete', reply: { text: 'Ready' } })
    const transcript = await service.quickList(owner, { instanceId: bot.id })
    expect(transcript.items).toMatchObject([
      { requestKey: 'second', state: 'queued' },
      { requestKey: 'first', state: 'complete', answer: { text: 'Ready' } }
    ])
    const follow = {
      ...args,
      text: 'Continue',
      requestKey: 'follow',
      home: false,
      followUp: result.assignmentId
    }
    const next = await service.quickAsk(owner, follow)
    expect(next.status).toBe('assigned')
    const prompt = { instanceId: bot.id, sessionId: chatId, messageId: message, text: 'Continue' }
    expect(await service.quickProviderNote(owner, prompt)).toContain('"answer":"Ready"')
    expect(await service.quickProviderNote(null, prompt)).toBeNull()
    expect(await service.quickProviderNote(owner, { ...prompt, text: 'different' })).toBeNull()
  } finally {
    settle.resolve()
    release.resolve()
    await client?.dispose()
    vi.restoreAllMocks()
    await rm(userData, { recursive: true, force: true })
  }
})
