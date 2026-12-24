import { defineMethod, type RpcContext } from '../../core'
import {
  AgentsContextOriginalsParams,
  AgentsContextListParams,
  AgentsContextSaveParams,
  AgentsContextRemoveParams
} from '../../../../../shared/rpc-contract/agents/agents-params'
import { agentsServiceFor, resolveAgentActor } from '../../../../agents/agents-host'
import { AgentsError } from '../../../../agents/agents-error'
import { localEngram, scopeKey } from '../../../../bots/engram-context'
import { originalPage, originalJournal } from '../../../../agents/original-messages'
import { base } from './agents-method-support'

async function access(context: RpcContext, target: { chatId: string; instanceId: string }) {
  const service = await agentsServiceFor(context.runtime)
  const resolve = async () => {
    const actor = await resolveAgentActor(service, context)
    return service.current().memoryScope(target.chatId, target.instanceId, actor)
  }
  const scope = await resolve()
  if (!scope) {
    throw new AgentsError('forbidden', 'Shared context is disabled or you do not own this chat.')
  }
  const key = scopeKey(scope)
  return { scope, check: async () => scopeKey(await resolve()) === key, memory: localEngram() }
}

export const AGENTS_CONTEXT_METHODS = [
  defineMethod({
    ...base,
    name: 'agents.context.originals',
    params: AgentsContextOriginalsParams,
    handler: async (p, c) => {
      const service = await agentsServiceFor(c.runtime)
      return originalPage(
        {
          view: () => service.current(),
          actor: () => resolveAgentActor(service, c),
          homeDisplays: service.remote.homeDisplays,
          journal: originalJournal(c.runtime)
        },
        p
      )
    }
  }),
  defineMethod({
    ...base,
    name: 'agents.context.list',
    params: AgentsContextListParams,
    handler: async (p, c) => {
      const { memory, scope, check } = await access(c, p)
      return { decisions: await memory.list(scope, check, p.query) }
    }
  }),
  defineMethod({
    ...base,
    name: 'agents.context.save',
    params: AgentsContextSaveParams,
    handler: async (p, c) => {
      const { memory, scope, check } = await access(c, p)
      return memory.save(scope, check, {
        topic: p.topic,
        text: p.text,
        sourceChatId: p.chatId,
        expectedRevision: p.expectedRevision
      })
    }
  }),
  defineMethod({
    ...base,
    name: 'agents.context.remove',
    params: AgentsContextRemoveParams,
    handler: async (p, c) => {
      const { memory, scope, check } = await access(c, p)
      return memory.remove(scope, check, p.topic, p.expectedRevision)
    }
  })
] as const
