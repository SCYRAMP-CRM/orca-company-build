import { defineMethod } from '../../core'
import { base, run } from './agents-method-support'
import {
  AgentsChatListParams,
  AgentsChatAddHomeParams,
  AgentsChatCreateParams,
  AgentsChatOpenParams
} from '../../../../../shared/rpc-contract/agents/agents-params'

export const AGENTS_CHAT_METHODS = [
  defineMethod({
    ...base,
    name: 'agents.chat.list',
    params: AgentsChatListParams,
    handler: (p, c) => run(c, (s, a) => s.listChats(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.chat.addHome',
    params: AgentsChatAddHomeParams,
    handler: (p, c) =>
      run(c, async (s, a) => {
        await c.runtime.ensureStructuredAgentSessionHost()
        const result = await s.addHome(a, p)
        c.runtime.notifyBotsChanged({ botIds: [p.instanceId], kinds: ['chats'] })
        return result
      })
  }),
  defineMethod({
    ...base,
    name: 'agents.chat.create',
    params: AgentsChatCreateParams,
    handler: (p, c) => run(c, (s, a) => s.createChat(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.chat.open',
    params: AgentsChatOpenParams,
    handler: (p, c) => run(c, (s, a) => s.openChat(a, p))
  })
] as const
