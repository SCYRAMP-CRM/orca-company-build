import { simulateCatalog } from './agents-simulation-catalog'
import type {
  AgentsMethod,
  AgentsRpc,
  AgentsWhoami
} from '../../../../shared/agents/agents-contract'
import type { AgentsCall, AgentsHost, FloorOption } from './agents-api'
import { createSimChats } from './agents-simulation-chat'
import {
  SIM_USERS,
  SimError,
  chatIdFor,
  simulatedFloors,
  isSimCatalogRequest,
  isSimFloorRequest,
  type SimRequest
} from './agents-simulation-data'
import { seedSimulation } from './agents-simulation-seed'
import { simulationViews } from './agents-simulation-views'
import { simulateFloorWork } from './agents-simulation-floor-work'

const BASIC_METHODS = [
  'agents.whoami',
  'agents.counts',
  'agents.access.get',
  'agents.chat.read',
  'agents.chat.send',
  'agents.search'
] as const satisfies readonly AgentsMethod[]

function isBasicRequest(
  request: SimRequest
): request is SimRequest<(typeof BASIC_METHODS)[number]> {
  return BASIC_METHODS.some((method) => request[0] === method)
}

// SIMULATION. Made-up people, templates, instances and issues that behave like the `agents.*` server, so the
// Agents screens can be built, tested and previewed before (and apart from) the real server. Nothing here is
// real data, and the page says so whenever it runs on this.
export type AgentsHostChatLog = { userId: string; chatId: string; instanceId: string }
export type SimServer = {
  hostFor: (userId: string) => AgentsHost
  floors: FloorOption[]
  reset: () => void
  opened: AgentsHostChatLog[]
  /** Ends a person's access: every later call of theirs is refused, as after an owner revokes the device. */
  revoke: (userId: string) => void
  restore: (userId: string) => void
  /** Changes whether members get the Orca screen (off by default: only the owner has it). */
  setMemberOrcaScreen: (on: boolean) => void
  /** Makes the host report this instance's template as applied, failed or pending. */
  setExecutionState: (instanceId: string, state: 'applied' | 'failed' | 'pending') => void
  /** Sends that really reached the stand-in agent for a chat. */
  chatSends: (chatId: string) => number
  /** Id of the main chat of an instance on a Floor, and of an instance's Home chat. */
  floorChatId: (instanceId: string, floorId: string) => string
  /** Counts of calls by method, to prove what was (not) requested. */
  calls: Map<string, number>
}

export { SIM_USERS, SimError, simulatedFloors } from './agents-simulation-data'
export function createSimServer(
  options: { floorCount?: number; latencyMs?: number; memberOrcaScreen?: boolean } = {}
): SimServer {
  let memberOrcaScreen = options.memberOrcaScreen ?? false
  const revoked = new Set<string>()
  const chats = createSimChats()
  const calls = new Map<string, number>()
  const floors = simulatedFloors(options.floorCount ?? 1000)
  const opened: AgentsHostChatLog[] = []

  let data = seedSimulation(floors)
  const keyResults = new Map<string, unknown>()
  function seedChats(): void {
    // Ravi's reviewer on Billing has some history; the Release bot Home chat has one line.
    chats.seed(chatIdFor('bot-ravi-rev', 'floor-0001'), [
      ['user', 'Can you look at the retry PR when you have a minute?'],
      ['assistant', 'Yes. I will start with the backoff change and report back here.']
    ])
    chats.seed('home-bot-ravi-rel', [['system', 'This is the Home chat of Release bot.']])
  }
  seedChats()

  function request<M extends AgentsMethod>(method: M, params: AgentsRpc[M][0]): SimRequest
  function request(method: AgentsMethod, params: unknown): [AgentsMethod, unknown] {
    return [method, params]
  }
  function handle<M extends AgentsMethod>(
    me: string,
    method: M,
    params: AgentsRpc[M][0]
  ): AgentsRpc[M][1]
  function handle(
    me: string,
    operation: AgentsMethod,
    params: AgentsRpc[AgentsMethod][0]
  ): unknown {
    const req = request(operation, params)
    calls.set(operation, (calls.get(operation) ?? 0) + 1)
    const user = SIM_USERS.find((u) => u.userId === me)
    if (!user) {
      throw new SimError(
        'unauthenticated',
        'This device is not signed in to Agents (device 3b9f1c2d-aaaa-4bbb-8ccc-0123456789ab). Ask the owner to add you.'
      )
    }
    if (revoked.has(me)) {
      throw new SimError('revoked', 'Your access to Agents was removed by the owner.')
    }

    const once = (make: () => unknown): unknown => {
      const key =
        params && 'requestKey' in params && params.requestKey
          ? [me, operation, params.requestKey].join('|')
          : null
      if (key && keyResults.has(key)) {
        return keyResults.get(key)
      }
      const result = make()
      if (key) {
        keyResults.set(key, result)
      }
      return result
    }
    if (isSimFloorRequest(req)) {
      return simulateFloorWork(data, me, once, ...req)
    }

    if (isSimCatalogRequest(req)) {
      return simulateCatalog(data, user, once, ...req)
    }
    if (!isBasicRequest(req)) {
      throw new SimError('invalid_argument', `${operation} is not simulated`)
    }
    const [method, p] = req
    const { levelOf, canSeeInstance, issueVisible, tplSummary, instSummary, has, placeOf } =
      simulationViews(data)
    const { templates, instances, issues, execOverride } = data
    switch (method) {
      case 'agents.whoami': {
        const who: AgentsWhoami = {
          userId: user.userId,
          organizationId: 'org-samplecorp',
          displayName: user.displayName,
          role: user.role
        }
        return who
      }
      case 'agents.counts': {
        const t = templates.filter((x) => levelOf(x, me))
        const i = instances.filter((x) => canSeeInstance(x, me))
        const open = issues.filter(
          (s) => issueVisible(s, me) && !['done', 'canceled'].includes(s.status)
        )
        return {
          templates: t.length,
          instances: i.length,
          myInstances: i.filter((x) => x.owner === me).length,
          openIssues: open.length,
          standaloneIssues: open.filter((s) => !s.floorId).length
        }
      }
      case 'agents.access.get':
        return { role: user.role, orcaScreen: user.role === 'owner' || memberOrcaScreen }
      case 'agents.chat.read':
        return chats.read(placeOf(p.chatId, me), p.after, p.limit)
      case 'agents.chat.send':
        return once(() => {
          const place = placeOf(p.chatId, me)
          if (execOverride.get(place.instanceId) === 'failed') {
            throw new SimError(
              'unavailable',
              'This Agent Instance cannot start chats: its Agent Template is not applied.'
            )
          }
          if (!String(p.text ?? '').trim()) {
            throw new SimError('invalid_argument', 'Write something to send.')
          }
          return chats.send(placeOf(p.chatId, me), p.text, Date.now())
        })
      case 'agents.search':
        return {
          templates:
            p.kind === 'instance'
              ? []
              : templates
                  .filter((t) => levelOf(t, me) && has(t.name, p.query))
                  .map((t) => tplSummary(t, me)),
          instances:
            p.kind === 'template'
              ? []
              : instances
                  .filter((i) => canSeeInstance(i, me) && has(i.name, p.query))
                  .map((i) => instSummary(i, me))
        }
    }
  }

  function hostFor(userId: string): AgentsHost {
    const call: AgentsCall = async (method, params) => {
      if (options.latencyMs) {
        await new Promise((r) => setTimeout(r, options.latencyMs))
      }
      return handle(userId, method, params)
    }
    const listFloors = async (): Promise<FloorOption[]> => {
      calls.set('floor.list', (calls.get('floor.list') ?? 0) + 1)
      if (revoked.has(userId) || !SIM_USERS.some((u) => u.userId === userId)) {
        throw new SimError('forbidden', 'Not allowed.')
      }
      return floors
    }
    return {
      call,
      simulated: true,
      listFloors,
      openChat: async (target) => {
        opened.push({ userId, chatId: target.chatId, instanceId: target.instanceId })
      }
    }
  }

  return {
    hostFor,
    floors,
    opened,
    calls,
    reset: () => {
      keyResults.clear()
      data = seedSimulation(floors)
      chats.reset()
      revoked.clear()
      seedChats()
    },
    revoke: (userId) => revoked.add(userId),
    restore: (userId) => revoked.delete(userId),
    setMemberOrcaScreen: (on) => {
      memberOrcaScreen = on
    },
    chatSends: chats.sends,
    setExecutionState: (instanceId, state) => {
      data.execOverride.set(instanceId, state)
    },
    floorChatId: chatIdFor
  }
}
