import { join } from 'node:path'
import { expect, vi } from 'vitest'
import { makeTestBot } from '../../bots/bot.test-fixture'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { OrchestrationDb } from '../../runtime/orchestration/db/orchestration-db'
import { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { createDevShareRuntime } from './dev-share-runtime'

export function makeShareFixture(root: string) {
  const db = new OrchestrationDb(join(root, 'orchestration.db'))
  const runtime = new OrcaRuntimeService()
  const target = { accountId: 'person-a', botId: 'agent-a', shareId: 'share-a' }
  const id = '10000000-0000-4000-8000-000000000001'
  const other = '10000000-0000-4000-8000-000000000002'
  const elsewhere = '10000000-0000-4000-8000-000000000003'
  const bot = makeTestBot({
    id: target.botId,
    folderWorkspaceId: 'alpha',
    shares: [
      {
        kind: 'account',
        shareId: target.shareId,
        accountId: target.accountId,
        addedAt: 1,
        acceptedAt: 2,
        email: 'example@example.test'
      }
    ]
  })
  const list = vi.spyOn(runtime.bots, 'list').mockReturnValue([bot])
  vi.spyOn(runtime.bots, 'assertEnabled').mockReturnValue(undefined)
  vi.spyOn(runtime, 'getOrchestrationDb').mockReturnValue(db)
  vi.spyOn(runtime, 'ensureStructuredAgentSessionHost').mockResolvedValue(undefined)
  const records = [id, other, elsewhere].map((sessionId) => ({
    sessionId,
    provider: 'codex',
    updatedAt: 10,
    currentFence: 1,
    providerHandleChain: [],
    location: {
      executionHostId: 'local',
      workspaceId: sessionId === elsewhere ? 'folder:beta' : 'folder:alpha'
    },
    conversationName: 'Test chat'
  }))
  for (const sessionId of [id, elsewhere]) {
    db.recordBotConversationActsFor(sessionId, {
      actsFor: [
        {
          kind: 'person',
          source: 'orca',
          userId: target.accountId,
          workspaceId: null,
          role: 'member'
        }
      ]
    })
  }
  const items: unknown[] = []
  let toolsDisabled = true
  const host = {
    deps: {
      toolFreeSession: () => toolsDisabled,
      store: {
        listConversations: () => records,
        getConversation: (value: string) => records.find((r) => r.sessionId === value) ?? null
      }
    },
    sessionAgent: () => 'codex',
    send: async (
      _: unknown,
      {
        envelope,
        body
      }: {
        envelope: { sessionId: string; clientOperationId: string }
        body: { blocks: { text: string }[] }
      }
    ) => {
      expect(envelope.sessionId).toBe(id)
      items.push(
        { itemId: 'u1', body },
        {
          itemId: 'a1',
          body: {
            kind: 'message',
            role: 'assistant',
            blocks: [{ type: 'text', text: `Received ${body.blocks[0]!.text}` }]
          }
        },
        { itemId: 't1', body: { kind: 'tool', output: 'never-visible' } }
      )
      return { ok: true, value: { clientMessageId: envelope.clientOperationId, queued: {} } }
    },
    history: async () => ({
      ok: true,
      page: { items, sessionId: id, submissions: [], removedItemIds: [] }
    })
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: synthetic provider implements the methods used by the filtered structured-session handlers.
  setStructuredAgentSessionHost(host as unknown as StructuredAgentSessionHost)
  const service = createDevShareRuntime(runtime)

  return {
    service,
    target,
    bot,
    id,
    other,
    elsewhere,
    items,
    disableTools: (disabled: boolean) => {
      toolsDisabled = disabled
    },
    remove: () => list.mockReturnValue([{ ...bot, shares: [] }]),
    restore: () => list.mockReturnValue([bot]),
    dispose: () => {
      setStructuredAgentSessionHost(null)
      db.close()
      vi.restoreAllMocks()
    }
  }
}
