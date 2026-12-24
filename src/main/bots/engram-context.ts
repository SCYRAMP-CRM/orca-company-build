import { join } from 'node:path'
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { AgentsService } from '../agents/agents-service'
import { agentsServiceFor, refreshAgentAccess } from '../agents/agents-host'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import { EngramMemory, sharedContextNote, type MemoryScope } from './engram-memory'
import { originalJournal, type OriginalAccess } from '../agents/original-messages'
import { originalRecall } from './original-recall'
import { mergedChatNote } from './merged-chat-context'
import { withTimeout } from '../../shared/concurrency/promise-timeout-fallback'

export function scopeKey(scope: MemoryScope | null): string | null {
  return scope
    ? JSON.stringify([scope.orgId, scope.ownerUserId, scope.instanceId, scope.floorId ?? null])
    : null
}

export function localEngram(): EngramMemory {
  return new EngramMemory(
    process.env.ORCA_ENGRAM_BIN?.trim() ?? '',
    join(getProfileUserDataPath(), 'agents', 'engram')
  )
}

type TurnInput = Pick<AgentJournalMessageItem, 'typedBy' | 'automationRun'> &
  Partial<Pick<AgentJournalMessageItem, 'blocks' | 'from' | 'role' | 'origin' | 'command'>>

// A Floor's own chats always use that Floor. Home may ask for a single named Floor explicitly.
export async function recallForChat(
  service: Pick<AgentsService, 'memoryScope' | 'mergedSources' | 'mergedMessages'> & {
    listFloorsForInstance: (
      ...args: Parameters<AgentsService['listFloorsForInstance']>
    ) =>
      | ReturnType<AgentsService['listFloorsForInstance']>
      | Promise<ReturnType<AgentsService['listFloorsForInstance']>>
  },
  memory: EngramMemory,
  actorNow: () => ReturnType<AgentsService['ownerActor']>,
  chatId: string,
  botId: string,
  question: string,
  refresh?: () => Promise<void>,
  access?: OriginalAccess
): Promise<string | null> {
  const resolve = (id: string) => {
    const actor = actorNow()
    return actor ? service.memoryScope(id, botId, actor) : null
  }
  const here = resolve(chatId)
  const actor = actorNow()
  if (!here || !actor) {
    return null
  }
  const targets = [{ id: chatId, scope: here, label: here.floorId ? 'this Floor' : 'Home' }]
  const name = question.match(/@floor\(([^()\r\n]{1,120})\)/i)?.[1]?.trim()
  if (!here.floorId && name) {
    const candidates = await service.listFloorsForInstance(actor, {
      instanceId: botId,
      query: name,
      limit: 50
    })
    const exact = candidates.items.filter(
      (row) => row.state === 'linked' && row.floorName?.toLowerCase() === name.toLowerCase()
    )
    const id = exact.length === 1 && !candidates.nextCursor ? exact[0]?.chat?.chatId : null
    const other = id ? resolve(id) : null
    if (id && other?.floorId && other.ownerUserId === here.ownerUserId) {
      targets.push({ id, scope: other, label: `Floor ${name}` })
    }
  }
  const snapshot = access?.view()
  const valid = () =>
    access?.view() === snapshot &&
    targets.every((t) => scopeKey(resolve(t.id)) === scopeKey(t.scope))
  const check = async () => {
    await refresh?.()
    return valid()
  }
  const remember = question.trim().match(/^remember:\s*([^=\r\n]{1,90}?)\s*=\s*([^\r\n]{1,1200})$/i)
  if (remember && remember[1]?.trim() && remember[2]?.trim()) {
    try {
      await memory.save(here, check, {
        topic: remember[1].trim(),
        text: remember[2].trim(),
        expectedRevision: null,
        sourceChatId: chatId
      })
      return valid()
        ? '[Orca: Engram saved this decision for the current chat group. Acknowledge the save.]'
        : null
    } catch {
      return valid()
        ? '[Orca: The decision could not be saved. Ask the user to check Shared context and edit an existing topic there.]'
        : null
    }
  }
  const notes = await Promise.all(
    targets.map(async ({ id, scope, label }) => {
      const [automatic, rows, history] = await Promise.all([
        access && here.role !== 'worker' && !/@merged\(/i.test(question)
          ? withTimeout(
              originalRecall(access, botId, id, chatId, label, question).catch(() => null),
              1200,
              null
            )
          : null,
        withTimeout(
          memory.list(scope, check, question.slice(0, 512), true).catch(() => []),
          1200,
          []
        ),
        withTimeout(
          mergedChatNote(service, actor, id, scope, question.slice(0, 512), valid).catch(
            () => null
          ),
          1200,
          null
        )
      ])
      return [sharedContextNote(rows, label), history, automatic].filter(Boolean).join('\n\n')
    })
  )
  return (await check()) ? notes.filter(Boolean).join('\n\n') || null : null
}

export async function engramTurnNote(
  runtime: OrcaRuntimeService,
  chatId: string,
  botId: string,
  message?: TurnInput,
  clientMessageId?: string
): Promise<string | null> {
  if (
    !message?.typedBy ||
    message.role !== 'user' ||
    message.from ||
    message.automationRun ||
    message.command ||
    message.origin
  ) {
    return null
  }
  const typed = message.typedBy
  if (typed.by === 'agent') {
    return null
  }
  const host = await agentsServiceFor(runtime)
  if (clientMessageId && host.current().isQuickInput(clientMessageId)) {
    return null
  }
  let full = false
  const refresh = async () => {
    full = typed.by === 'host' || (await refreshAgentAccess(host, typed.deviceId)).access === 'full'
  }
  await refresh()
  const actor = () => {
    const service = host.current()
    if (typed.by === 'host') {
      return service.ownerActor()
    }
    if (service.deviceRole(typed.deviceId) === 'revoked') {
      return null
    }
    return service.actorOfDevice(typed.deviceId) ?? (full ? service.ownerActor() : null)
  }
  const question =
    message.blocks?.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(' ') ?? ''
  return recallForChat(
    {
      memoryScope: (...args) => host.current().memoryScope(...args),
      mergedSources: (...args) => host.current().mergedSources(...args),
      mergedMessages: host.remote.mergedMessages,
      listFloorsForInstance: host.remote.listFloorsForInstance
    },
    localEngram(),
    actor,
    chatId,
    botId,
    question,
    refresh,
    {
      view: () => host.current(),
      actor: async () => actor(),
      journal: originalJournal(runtime)
    }
  )
}
