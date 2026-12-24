import type {
  AgentChatInstance,
  AgentChatMergeInput
} from '../../../../shared/agents/agents-contract'
import type { AgentsCall } from './agents-api'

export type MergeMode = 'reduce' | 'quit' | 'merge' | 'history'
export type MergeGroup = { instanceId: string; floorId?: string }
export type ChatMergePanelProps = MergeGroup & {
  mode: MergeMode
  chatId?: string
  initialCount?: number
  initialDestination?: string
  nativeDrafts?: boolean
  nativeHostId?: string
  call: AgentsCall
  onCommitting?: (value: boolean) => void
  onClose: () => void
  onChanged: (retiredIds: string[], targetId: string) => void
}

export async function readMergeGroup(
  call: AgentsCall,
  group: MergeGroup
): Promise<AgentChatInstance[]> {
  const chats: AgentChatInstance[] = []
  let cursor: string | undefined
  const role = group.floorId ? 'lead' : 'home'
  const seen = new Set<string>()
  do {
    const page = await call('agents.chat.list', { ...group, role, limit: 100, cursor })
    for (const item of page.items) {
      if (
        item.instanceId !== group.instanceId ||
        item.floorId !== group.floorId ||
        item.role !== role ||
        seen.has(item.chatId)
      ) {
        throw new Error('This group changed. Refresh and choose the chats again.')
      }
      seen.add(item.chatId)
      chats.push(item)
    }
    if (page.nextCursor && (!page.items.length || page.nextCursor === cursor)) {
      throw new Error('Could not load the complete chat list.')
    }
    cursor = page.nextCursor
  } while (cursor)
  return chats.sort((a, b) => Number(b.main) - Number(a.main) || a.ordinal - b.ordinal)
}

export function makeMergeInput(
  group: MergeGroup,
  chats: AgentChatInstance[],
  mode: MergeMode,
  count: number,
  keep: string[],
  source: string | undefined,
  destination: string
): AgentChatMergeInput | null {
  const main = chats.find((c) => c.main)
  if (
    !main ||
    chats.length < 2 ||
    mode === 'history' ||
    !chats.some((c) => c.chatId === destination)
  ) {
    return null
  }
  const reduce = mode === 'reduce'
  const kept = new Set(keep)
  if (
    reduce &&
    (!Number.isInteger(count) ||
      count < 1 ||
      count >= chats.length ||
      count !== kept.size ||
      !kept.has(main.chatId) ||
      !kept.has(destination))
  ) {
    return null
  }
  const sources = chats.filter((c) => (reduce ? !kept.has(c.chatId) : c.chatId === source))
  if (
    !sources.length ||
    sources.length > 1000 ||
    (reduce && chats.length - sources.length !== count) ||
    sources.some((c) => c.chatId === destination || (c.main && mode !== 'merge'))
  ) {
    return null
  }
  return {
    ...group,
    sourceChatIds: sources.map((c) => c.chatId),
    destinationChatId: destination,
    quit: mode !== 'merge'
  }
}
