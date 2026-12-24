import { defineMethod } from '../../core'
import { hideRetiredChatTabs } from '../../../../agents/agents-session-access'
import { base, run } from './agents-method-support'
import {
  AgentsChatMergePreviewParams,
  AgentsChatMergeParams,
  AgentsChatMergedHistoryParams,
  AgentsChatMergedMessagesParams
} from '../../../../../shared/rpc-contract/agents/agents-params'

export const AGENTS_MERGE_METHODS = [
  defineMethod({
    ...base,
    name: 'agents.chat.mergePreview',
    params: AgentsChatMergePreviewParams,
    handler: (p, c) =>
      run(c, async (s, a) => {
        await c.runtime.ensureStructuredAgentSessionHost()
        return s.mergePreview(a, p)
      })
  }),
  defineMethod({
    ...base,
    name: 'agents.chat.merge',
    params: AgentsChatMergeParams,
    handler: (p, c) =>
      run(c, async (s, a) => {
        await c.runtime.ensureStructuredAgentSessionHost()
        const result = await s.mergeChats(a, p)
        if (result.quit) {
          await hideRetiredChatTabs(c.runtime, result.sourceChatIds)
        }
        c.runtime.notifyBotsChanged({
          botIds: [p.instanceId],
          kinds: result.quit ? ['chats', 'workers', 'items'] : ['chats']
        })
        return result
      })
  }),
  defineMethod({
    ...base,
    name: 'agents.chat.mergedHistory',
    params: AgentsChatMergedHistoryParams,
    handler: (p, c) => run(c, (s, a) => s.mergedHistory(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.chat.mergedMessages',
    params: AgentsChatMergedMessagesParams,
    handler: (p, c) => run(c, (s, a) => s.mergedMessages(a, p))
  })
] as const
