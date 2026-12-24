import type { RpcContext } from '../../core'
import { agentsServiceFor, resolveAgentActor } from '../../../../agents/agents-host'
import type { AgentActor } from '../../../../agents/agents-ports'
import type { AgentsRemote } from '../../../../agents/agents-worker-protocol'

export async function run<T>(
  context: RpcContext,
  work: (service: AgentsRemote, actor: AgentActor) => T | Promise<T>
): Promise<T> {
  const service = await agentsServiceFor(context.runtime)
  return work(service.remote, await resolveAgentActor(service, context))
}

/** An unrecognized device may still ask whether this host is provisioned. */
export async function runService<T>(
  context: RpcContext,
  work: (service: Awaited<ReturnType<typeof agentsServiceFor>>) => T | Promise<T>
): Promise<T> {
  return work(await agentsServiceFor(context.runtime))
}

export const base = { permission: 'workspace', share: 'not-shared' } as const
