import type { AgentQuickStatus, AgentsQuickRpc } from '../../shared/agents/agents-contract'
import type { AgentsChats } from './agents-chats'
import type { AgentActor } from './agents-ports'
import type { AgentsQuickStore } from './agents-quick-store'
import type { AgentsRepository } from './agents-repository'
import { AgentsError } from './agents-error'
import { publicText } from './agents-quick-context'
import { num, str } from './agents-values'

export async function quickStatus(
  repo: AgentsRepository,
  chats: AgentsChats,
  store: AgentsQuickStore,
  delivering: ReadonlySet<string>,
  actor: AgentActor,
  input: AgentsQuickRpc['agents.quick.status'][0]
): Promise<AgentQuickStatus> {
  const { assignmentId: id } = input
  const row = store.locate(actor, input)
  if (input.source) {
    if (!row.chat_id) {
      throw new AgentsError('not_found', 'No conversation is available.')
    }
    const view = await chats.chatView(actor, {
      chatId: str(row.chat_id),
      after: input.after,
      limit: 80
    })
    store.locate(actor, input)
    if (
      view.instanceId !== input.instanceId ||
      view.chatId !== row.chat_id ||
      view.floorId !== row.floor_id
    ) {
      throw new AgentsError('not_found', 'The original conversation is unavailable.')
    }
    return {
      status: 'source',
      view: {
        ...view,
        messages: view.messages
          .filter((m) => m.role !== 'system')
          .map((m) => ({ ...m, text: publicText(m.text) }))
      }
    }
  }
  const cached = store.answer(row)
  if (cached) {
    return { status: 'complete', reply: cached }
  }
  if (!row.chat_id || delivering.has(id)) {
    return { status: 'pending' }
  }
  const reply = await repo.ports.chats.quickReply?.({
    chatId: str(row.chat_id),
    messageId: str(row.message_id),
    sentText: store.message(row),
    throughSessionId: str(row.session_id),
    afterSequence: num(row.after_sequence)
  })
  const fresh = store.locate(actor, input)
  const saved = store.answer(fresh)
  if (saved) {
    return { status: 'complete', reply: saved }
  }
  if (!reply || reply.status === 'source') {
    throw new AgentsError('unavailable', 'The reply could not be verified.')
  }
  if (reply.status === 'complete') {
    if (reply.reply.role !== 'assistant') {
      throw new AgentsError('unavailable', 'The reply could not be verified.')
    }
    store.complete(id, reply.reply)
    return { status: 'complete', reply: store.answer(store.locate(actor, input))! }
  }
  if (row.delivery !== 'sent') {
    return { status: 'unknown' }
  }
  if (reply.status === 'failed') {
    store.setState(id, 'failed')
  }
  return reply
}
