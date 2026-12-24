import type { AgentChatInstance } from '../../shared/agents/agents-contract'
import { botSatelliteWorkspaces } from '../../shared/bots/bot-homes'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { BotChatTreeDispatch, BotChatTreePlaced } from '../../shared/bots/bot-chat-tree-model'

export async function agentSidebarChats(
  runtime: OrcaRuntimeService,
  botId: string
): Promise<ReadonlyMap<string, AgentChatInstance | null>> {
  if (!botSatelliteWorkspaces(botId).length) {
    return new Map()
  }
  const { agentsServiceFor } = await import('../agents/agents-host')
  return (await agentsServiceFor(runtime)).current().botTreeChats(botId)
}

/** Follow the actual creator before closed chats' Dispatches can fall back to Home. */
export function floorWorkerPlacement(
  agentChats: ReadonlyMap<string, AgentChatInstance | null> | undefined,
  created: readonly BotChatTreeDispatch[],
  rootOf: (sessionId: string) => string,
  destination?: (chatId: string) => string
) {
  const hidden = new Set<string>()
  const floorParents = new Set<string>()
  const floorWorkspaces = new Set<string>()
  const moved = new Map<string, string>()
  for (const [id, chat] of agentChats ?? []) {
    if (chat === null && destination) {
      const to = destination(id)
      if (id !== to && agentChats?.get(to)) {
        moved.set(id, to)
      }
    }
    if (!chat || chat.role === 'worker') {
      hidden.add(id)
    }
    if (!chat || chat.floorId) {
      floorParents.add(id)
    }
  }
  // Keep the original Dispatch creator for auditing and place its work under the surviving chat.
  const dispatches = moved.size
    ? created.map((run) => {
        const to = run.chatId && moved.get(run.chatId)
        return to ? { ...run, chatId: to } : run
      })
    : created
  if (floorParents.size) {
    const children = new Map<string, BotChatTreeDispatch[]>()
    for (const dispatch of dispatches) {
      if (!dispatch.chatId) {
        continue
      }
      const rows = children.get(dispatch.chatId) ?? []
      rows.push(dispatch)
      children.set(dispatch.chatId, rows)
    }
    // Iterating a Set also visits newly added ids. Cycles and retries are visited only once.
    for (const id of floorParents) {
      for (const dispatch of children.get(id) ?? []) {
        if (dispatch.workerSessionId) {
          const worker = rootOf(dispatch.workerSessionId)
          if (!agentChats?.get(worker)) {
            hidden.add(worker)
            floorParents.add(worker)
          }
        }
        if (dispatch.worktreeId) {
          floorWorkspaces.add(dispatch.worktreeId)
        }
      }
    }
  }
  return { hidden, floorParents, floorWorkspaces, dispatches }
}

/** A worker started in the bot's home runs in a chat there too; it lists once, as the worker row under
 *  the chat that started it, unless workers of its own sit under it. The omitted chats are kept for search. */
export function partitionWorkerChats<T extends { chatId: string }>(
  chats: readonly T[],
  placed: readonly BotChatTreePlaced[],
  rootOf: (sessionId: string) => string
): { shown: T[]; hidden: T[] } {
  const workerChats = new Set(
    placed.flatMap(({ dispatch, chatId }) => {
      const own = dispatch.workerSessionId ? rootOf(dispatch.workerSessionId) : null
      return own && own !== chatId ? [own] : []
    })
  )
  const starters = new Set(placed.map(({ chatId }) => chatId))
  const shown: T[] = []
  const hidden: T[] = []
  for (const chat of chats) {
    if (!workerChats.has(chat.chatId) || starters.has(chat.chatId)) {
      shown.push(chat)
    } else {
      hidden.push(chat)
    }
  }
  return { shown, hidden }
}
