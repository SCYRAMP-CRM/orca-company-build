import { defineMethod } from '../../core'
import { typedByOf } from '../../callers/rpc-caller-typed-by'
import {
  AgentsQuickAskParams,
  AgentsQuickListParams,
  AgentsQuickStatusParams
} from '../../../../../shared/rpc-contract/agents/quick-params'
import { base, run } from './agents-method-support'

export const AGENTS_QUICK_METHODS = [
  defineMethod({
    ...base,
    name: 'agents.quick.ask',
    params: AgentsQuickAskParams,
    handler: (p, c) =>
      run(c, async (s, a) => {
        await c.runtime.ensureStructuredAgentSessionHost()
        return s.quickAsk(a, p, typedByOf(c))
      })
  }),
  defineMethod({
    ...base,
    name: 'agents.quick.list',
    params: AgentsQuickListParams,
    handler: (p, c) => run(c, (s, a) => s.quickList(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.quick.status',
    params: AgentsQuickStatusParams,
    handler: (p, c) => run(c, (s, a) => s.quickStatus(a, p))
  })
] as const
