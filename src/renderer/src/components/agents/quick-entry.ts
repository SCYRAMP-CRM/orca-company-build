import type { AgentsWhoami } from '../../../../shared/agents/agents-contract'
import { agentReadAccess } from '../../../../shared/agents/agents-access-refresh'
import type { AgentsCall } from './agents-api'

export class QuickEntryError extends Error {
  readonly reason: 'unsupported' | 'changed'

  constructor(reason: 'unsupported' | 'changed') {
    super(reason)
    this.reason = reason
  }
}

type Viewer = Pick<AgentsWhoami, 'userId' | 'organizationId' | 'role'>

// An older host can silently discard readOnly. Require a positive authenticated capability.
export async function quickIdentity(call: AgentsCall, expected?: Viewer): Promise<AgentsWhoami> {
  const me = await call('agents.whoami', undefined)
  if (!me || me.quickReadOnly !== true) {
    throw new QuickEntryError('unsupported')
  }
  if (
    !me.userId ||
    !me.organizationId ||
    (me.role !== 'owner' && me.role !== 'member') ||
    (expected &&
      (expected.userId !== me.userId ||
        expected.organizationId !== me.organizationId ||
        expected.role !== me.role))
  ) {
    throw new QuickEntryError('changed')
  }
  return me
}

export async function readQuickEntry(call: AgentsCall, instanceId: string, actor?: Viewer) {
  const delays = [150, 350, 750]
  let expected = actor
  for (let attempt = 0; ; attempt++) {
    try {
      const me = await quickIdentity(call, expected)
      expected = me
      const instance = await call('agents.instances.get', { instanceId, readOnly: true })
      if (instance.id !== instanceId) {
        throw new QuickEntryError('changed')
      }
      await quickIdentity(call, me)
      return { me, name: instance.name }
    } catch (error) {
      const wait = delays[attempt]
      if (agentReadAccess(error) !== 'refreshing' || wait === undefined) {
        throw error
      }
      await new Promise<void>((resolve) => setTimeout(resolve, wait))
    }
  }
}
