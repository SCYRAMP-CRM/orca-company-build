// SIMULATION of agents.chat.read / agents.chat.send. A deterministic stand-in: the agent "works" for a fixed number
// of reads and then answers with a fixed sentence. No provider is ever called.
import type { AgentChatMessage, AgentChatView } from '../../../../shared/agents/agents-contract'

export type SimChatPlace = Pick<
  AgentChatView,
  'chatId' | 'instanceId' | 'instanceName' | 'name' | 'floorId'
>

type SimChat = { messages: AgentChatMessage[]; readsLeft: number; sends: number }

export const SIM_WORK_READS = 4

export type SimChats = {
  /** Calls `place` first (it throws when the caller may not see the chat) and returns the chat as the server would. */
  read: (place: SimChatPlace, after: string | undefined, limit: number | undefined) => AgentChatView
  send: (place: SimChatPlace, text: string, now: number) => { accepted: true; chatId: string }
  seed: (chatId: string, messages: [AgentChatMessage['role'], string][]) => void
  /** How many sends actually reached the stand-in (a retried key must not add to it). */
  sends: (chatId: string) => number
  reset: () => void
}

export function createSimChats(): SimChats {
  let chats = new Map<string, SimChat>()
  const chat = (id: string): SimChat => {
    let found = chats.get(id)
    if (!found) {
      found = { messages: [], readsLeft: 0, sends: 0 }
      chats.set(id, found)
    }
    return found
  }
  const push = (c: SimChat, role: AgentChatMessage['role'], text: string, now: number): void => {
    c.messages.push({ id: `m${c.messages.length + 1}`, role, text, createdAt: now })
  }
  return {
    read(place, after, limit) {
      const c = chat(place.chatId)
      // The agent "finishes" on the read after the one that started it, so running is seen for a while.
      if (c.readsLeft > 0) {
        c.readsLeft -= 1
        if (c.readsLeft === 0) {
          const last = c.messages.toReversed().find((m) => m.role === 'user')
          push(c, 'assistant', `(stand-in reply) I received: ${last?.text ?? ''}`, Date.now())
        }
      }
      const start =
        after === undefined ? Math.max(0, c.messages.length - (limit ?? 100)) : Number(after)
      return {
        ...place,
        messages: c.messages.slice(start),
        running: c.readsLeft > 0,
        next: String(c.messages.length),
        empty: c.messages.length === 0
      }
    },
    send(place, text, now) {
      const c = chat(place.chatId)
      if (c.readsLeft > 0) {
        const error = Object.assign(new Error('The agent is still working on the last message.'), {
          code: 'invalid_argument'
        })
        throw error
      }
      push(c, 'user', text, now)
      c.sends += 1
      c.readsLeft = SIM_WORK_READS
      return { accepted: true, chatId: place.chatId }
    },
    seed(chatId, messages) {
      const c = chat(chatId)
      for (const [role, text] of messages) {
        push(c, role, text, Date.now())
      }
    },
    sends: (chatId) => chats.get(chatId)?.sends ?? 0,
    reset: () => {
      chats = new Map()
    }
  }
}
