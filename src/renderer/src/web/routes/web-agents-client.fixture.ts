// DEV-ONLY FIXTURE (web-access-fixture.html). Stands in for web-agents-client.ts so the real shell can be shown and
// tested against a deterministic made-up server. A private vite config swaps it in; the web build never sees it.
import { createSimServer, simulatedFloors } from '@/components/agents/agents-simulation'
import type { AgentsHost, FloorOption } from '@/components/agents/agents-api'
import type { AgentsMethod, AgentsRpc } from '../../../../shared/agents/agents-contract'

// The shell rewrites the address to ?page=agents, which drops the fixture's own settings; they live in the tab.
const incoming = new URLSearchParams(window.location.search)
for (const key of ['answer', 'as', 'latency']) {
  const value = incoming.get(key)
  if (value !== null) {
    window.sessionStorage.setItem(`fixture-${key}`, value)
  }
}
const params = new URLSearchParams()
for (const key of ['answer', 'as', 'latency']) {
  const value = window.sessionStorage.getItem(`fixture-${key}`)
  if (value !== null) {
    params.set(key, value)
  }
}
const server = createSimServer({
  floorCount: 20,
  latencyMs: Number(params.get('latency') ?? 40),
  memberOrcaScreen: false
})

type Fixture = {
  /** owner | member | revoked | unconfigured | denied | error | malformed | pending | legacy | none */
  answer: string
  user: string
  accessCalls: number
  setAnswer: (answer: string) => void
}
const fixture: Fixture = {
  answer: params.get('answer') ?? 'owner',
  user: params.get('as') ?? 'u-ravi',
  accessCalls: 0,
  setAnswer: (answer) => {
    fixture.answer = answer
  }
}
Object.assign(window, { __fixture: fixture })

const DEVICE = '3b9f1c2d-aaaa-4bbb-8ccc-0123456789ab'
const err = (code: string, message: string): Error => Object.assign(new Error(message), { code })

// The fixture can return malformed wire responses so the access gate has to validate them.
export function callAgents<M extends AgentsMethod>(
  method: M,
  params: AgentsRpc[M][0]
): Promise<AgentsRpc[M][1]>
export async function callAgents(
  method: AgentsMethod,
  params2: AgentsRpc[AgentsMethod][0]
): Promise<unknown> {
  if (method === 'agents.access.get') {
    fixture.accessCalls += 1
    await new Promise((r) => setTimeout(r, Number(params.get('latency') ?? 40)))
    switch (fixture.answer) {
      case 'owner':
        return { role: 'owner', orcaScreen: true }
      case 'member':
        return { role: 'member', orcaScreen: false }
      case 'revoked':
        throw err('revoked', 'RAW server text: removed')
      case 'unconfigured':
        throw err(
          'unauthenticated',
          `This device is not signed in to Agents (device ${DEVICE}). Ask the owner to add you.`
        )
      case 'denied':
        throw err('forbidden', 'RAW forbidden internals')
      case 'error':
        throw new Error('RAW socket error 10.0.0.4')
      case 'malformed':
        return { role: 'owner', orcaScreen: 'true' }
      case 'none':
        return undefined
      case 'legacy':
        throw err('method_not_found', 'no such method')
      case 'pending':
        return new Promise<never>(() => {})
    }
  }
  // Everything else is the sim for the chosen person; a member sees only their own records.
  const user = fixture.answer === 'owner' ? 'u-asha' : fixture.user
  return server.hostFor(user).call(method, params2)
}

export async function listAgentFloors(): Promise<FloorOption[]> {
  return simulatedFloors(20)
}

export function createWebAgentsHost(openChat: AgentsHost['openChat']): AgentsHost {
  return { call: callAgents, listFloors: listAgentFloors, openChat, simulated: true }
}
