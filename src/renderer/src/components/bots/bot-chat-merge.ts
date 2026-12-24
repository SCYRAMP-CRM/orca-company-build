import { useAppStore } from '@/store'
import type { BotRef } from '@/lib/bot-hosts'
import type { BotChatTreeChat } from '../../../../shared/bots/bot-chat-tree'
import type { AgentChatInstance } from '../../../../shared/agents/agents-contract'
import type { MergeMode } from '../agents/chat-merge-model'

/** Only a live, host-identified Home or lead belongs to a merge group. */
export function mergeableBotChat(bot: BotRef, chat: BotChatTreeChat): AgentChatInstance | null {
  const source = chat.agentChat
  if (
    chat.closed ||
    chat.run ||
    chat.homeOf ||
    !source ||
    source.instanceId !== bot.id ||
    source.chatId !== chat.chatId
  ) {
    return null
  }
  return (source.role === 'home' && !source.floorId) || (source.role === 'lead' && source.floorId)
    ? source
    : null
}

export type BotChatMergeRequest = {
  bot: BotRef & { name: string }
  mode: MergeMode | 'originals'
  floorId?: string
  floorName?: string
  chatId?: string
  initialCount?: number
  initialDestination?: string
}

export function openBotChatMerge(request: BotChatMergeRequest): void {
  const { id, hostId, name } = request.bot
  useAppStore
    .getState()
    .openModal('bot-chat-merge', { request: { ...request, bot: { id, hostId, name } } })
}
