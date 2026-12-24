import { defineMethod } from '../../core'
import {
  AgentsCapabilityGrantsParams,
  AgentsCapabilityPutParams,
  AgentsInstanceGetParams,
  AgentsInstanceUpgradeParams
} from '../../../../../shared/rpc-contract/agents/agents-params'
import { base, run } from './agents-method-support'

/** What an Agent Instance runs with: capability catalog, grants, version upgrade (item 112). */
export const AGENTS_EXECUTION_METHODS = [
  defineMethod({
    ...base,
    name: 'agents.capabilities.list',
    params: null,
    handler: (_p, c) => run(c, (s) => s.listCapabilities())
  }),
  defineMethod({
    ...base,
    name: 'agents.capabilities.put',
    params: AgentsCapabilityPutParams,
    handler: (p, c) => run(c, (s, a) => s.putCapability(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.users.setCapabilityGrants',
    params: AgentsCapabilityGrantsParams,
    handler: (p, c) => run(c, (s, a) => s.setCapabilityGrants(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.instances.upgrade',
    params: AgentsInstanceUpgradeParams,
    handler: (p, c) => run(c, (s, a) => s.upgradeInstance(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.instances.execution',
    params: AgentsInstanceGetParams,
    handler: (p, c) => run(c, (s, a) => s.instanceExecution(a, p.instanceId))
  })
]
