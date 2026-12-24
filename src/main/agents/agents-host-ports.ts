import type { takeQuickSession } from './agents-owner-session'
import { AsyncLocalStorage } from 'node:async_hooks'
import { registerBotSatelliteWorkspace } from '../../shared/bots/bot-homes'
import type { AgentsPorts } from './agents-ports'
import { AgentsError } from './agents-error'
import type { AgentHostAction, AgentHostRead, AgentsRemote } from './agents-worker-protocol'
import type { runtimeReader } from './agents-runtime-snapshot'

type Validation = Awaited<ReturnType<NonNullable<AgentsPorts['chats']['prepareMerge']>>>
type Operation = {
  op: keyof AgentsRemote
  quick?: ReturnType<typeof takeQuickSession>
  sending?: boolean
  merge?: { ids: readonly string[]; check: Validation; claimForQuick?: string }
}

/** A host grant lasts only through its worker operation, including the return trip after commit. */
export class AgentHostPorts {
  private readonly owners = new Map<string, number>()
  private readonly delivery = new AsyncLocalStorage<number>()
  readonly calls = new Map<number, Operation>()

  constructor(
    private readonly ports: AgentsPorts,
    private readonly current: () => ReturnType<typeof runtimeReader>
  ) {}

  held(id: string, mergeOnly = false): boolean {
    if (!this.owners.size) {
      return false
    }
    const holder = this.owners.get(this.ports.chats.rootOf?.(id) ?? id)
    return (
      holder !== undefined &&
      holder !== this.delivery.getStore() &&
      (!mergeOnly || this.calls.get(holder)?.op === 'mergeChats')
    )
  }

  release(owner: number): void {
    for (const [id, holder] of this.owners) {
      if (holder === owner) {
        this.owners.delete(id)
      }
    }
    this.calls.delete(owner)
  }

  private operation(owner: number): Operation {
    const entry = this.calls.get(owner)
    if (!entry) {
      throw new AgentsError('unavailable', 'This Agents request is no longer active.')
    }
    return entry
  }

  read(owner: number, call: AgentHostRead): unknown {
    const pending = this.operation(owner)
    const { bots, floors, chats } = this.ports
    switch (call.op) {
      case 'botList':
        return bots.list()
      case 'botGet':
        return bots.get(call.id)
      case 'floor':
        return floors.get(...call.args)
      case 'root':
        return chats.rootOf?.(call.id) ?? call.id
      case 'location':
        return chats.locationOf(call.id)
      case 'dispatches':
        return chats.dispatches!(call.leads)
      case 'mergeState': {
        const merge = pending.merge
        const holder = this.owners.get(call.id)
        if (!merge || !merge.ids.includes(call.id) || (holder !== undefined && holder !== owner)) {
          return { busy: true, throughSequence: 0 }
        }
        if (pending.op === 'mergeChats') {
          if (merge.ids.some((id) => this.owners.has(id) && this.owners.get(id) !== owner)) {
            return { busy: true, throughSequence: 0 }
          }
          // No send, delete, or other close can enter between validation and the writer's reply.
          for (const id of merge.ids) {
            this.owners.set(id, owner)
          }
        }
        const state = merge.check(call.id)
        if (pending.op === 'quickAsk' && merge.claimForQuick === call.id && !state.busy) {
          this.owners.set(call.id, owner)
        }
        return state
      }
    }
  }

  async act(owner: number, call: AgentHostAction): Promise<unknown> {
    const pending = this.operation(owner)
    const { bots, chats, items, workspaces, execution } = this.ports
    switch (call.op) {
      case 'botCreate':
        return bots.create(call.input)
      case 'botRename':
        return bots.rename(...call.args)
      case 'home':
        return bots.ensureHome(call.id)
      case 'workspace':
        return workspaces.ensureFloorWorkspace(call.input)
      case 'itemAdd':
        return items.add(call.input)
      case 'itemReassign':
        return items.reassign(call.input)
      case 'execution':
        return execution.apply(call.input)
      case 'chatRead':
        return chats.read(call.input)
      case 'quickReply':
        if (!chats.quickReply) {
          throw new AgentsError('unavailable', 'Quick replies are unavailable.')
        }
        return chats.quickReply(call.input)
      case 'chatOpen': {
        const { bot, workspaceKey } = call.input
        registerBotSatelliteWorkspace(bot.id, workspaceKey)
        return chats.ensureFloorChat(call.input)
      }
      case 'chatSend': {
        const { actor, chatId, botId, quickTarget } = call.input
        const grant = pending.quick
        if (pending.op === 'quickAsk' && (pending.sending || this.owners.get(chatId) !== owner)) {
          throw new AgentsError('unavailable', 'The selected chat is no longer available.')
        }
        pending.sending = true
        const release = () => {
          if (this.owners.get(chatId) === owner) {
            this.owners.delete(chatId)
          }
        }
        const accepted = Promise.withResolvers<void>()
        const admitted = () => {
          release()
          accepted.resolve()
        }
        const beforeDelivery = () => {
          if (this.calls.get(owner) !== pending) {
            return false
          }
          const holder = this.owners.get(chatId)
          if (!grant) {
            return (
              !actor.ownerSession &&
              (holder === undefined || holder === owner) &&
              this.current().acceptsSend(actor, chatId)
            )
          }
          return (
            pending.op === 'quickAsk' &&
            holder === owner &&
            pending.merge?.claimForQuick === chatId &&
            !!quickTarget &&
            (!grant.home || quickTarget.floorId === undefined) &&
            (!grant.floorId || quickTarget.floorId === grant.floorId) &&
            grant.current() &&
            this.current().acceptsSend(actor, chatId, {
              original: grant.actor,
              botId,
              floorId: quickTarget.floorId,
              workspaceId: quickTarget.workspaceId
            })
          )
        }
        try {
          if ((grant && !(await grant.refresh())) || !beforeDelivery()) {
            throw new AgentsError('revoked', 'This chat is no longer available.')
          }
          const delivery = this.delivery.run(owner, () =>
            chats.send({ ...call.input, beforeDelivery, admitted })
          )
          // Quick polls the original journal for the reply. The host still observes settlement.
          return await (pending.op === 'quickAsk'
            ? Promise.race([delivery, accepted.promise])
            : delivery)
        } finally {
          release()
        }
      }
      case 'prepareMerge': {
        const check = await chats.prepareMerge!(...call.args)
        pending.merge = { ids: call.args[0], check, claimForQuick: call.args[2] }
        return null
      }
    }
  }
}
