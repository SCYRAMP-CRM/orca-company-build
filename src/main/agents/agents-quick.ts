import type {
  AgentChatInstance,
  AgentQuickInput,
  AgentQuickResult,
  AgentQuickStatus,
  AgentsQuickRpc
} from '../../shared/agents/agents-contract'
import type { AgentJournalTypedBy } from '../../shared/agent-session/journal/agent-journal-typed-by'
import type { AgentsAccess } from './agents-access'
import type { AgentsChats } from './agents-chats'
import { AgentsError } from './agents-error'
import type { AgentsLegacy } from './agents-legacy'
import type { AgentActor } from './agents-ports'
import { quickStatus } from './agents-quick-status'
import { quickRequest, type QuickRequest } from './agents-quick-record'
import { planQuick } from './agents-quick-context'
import { str } from './agents-values'
import { quickDestination } from './agents-quick-routing'
import { AgentsQuickStore } from './agents-quick-store'
import type { AgentsRepository } from './agents-repository'
import type { AgentsUsers } from './agents-users'

type Guard = Awaited<ReturnType<NonNullable<AgentsRepository['ports']['chats']['prepareMerge']>>>

export class AgentsQuick {
  private readonly store: AgentsQuickStore
  readonly providerNote: AgentsQuickStore['providerNote']
  private readonly active = new Map<
    string,
    { fingerprint: string; result: Promise<AgentQuickResult> }
  >()
  private readonly delivering = new Set<string>()

  constructor(
    private readonly repo: AgentsRepository,
    private readonly access: AgentsAccess,
    private readonly chats: AgentsChats,
    _legacy: AgentsLegacy,
    users: AgentsUsers
  ) {
    this.store = new AgentsQuickStore(repo, access, users)
    this.providerNote = this.store.providerNote.bind(this.store)
  }

  // Quick must not register a bot or index unrelated work. The store checks the current
  // actor and existing instance for every read, send and replay before accessing history.
  async ask(
    actor: AgentActor,
    input: AgentQuickInput,
    typedBy?: AgentJournalTypedBy
  ): Promise<AgentQuickResult> {
    const request = quickRequest(input)
    this.store.check(actor, input)
    const key = JSON.stringify([actor.userId, input.requestKey])
    const old = this.active.get(key)
    if (old && !input.retryId && old.fingerprint !== request.fingerprint) {
      throw new AgentsError(
        'request_key_conflict',
        'That request key was used for a different question.'
      )
    }
    const previous = this.store.previous(actor, request)
    if (previous && (previous.chat_id || previous.local)) {
      return { status: 'assigned', ...this.store.target(previous) }
    }
    const result = old?.result ?? this.assign(actor, request, typedBy)
    if (!old) {
      this.active.set(key, { fingerprint: request.fingerprint, result })
    }
    try {
      const outcome = await result
      this.store.check(actor, input)
      if (outcome.status === 'clarify') {
        return { status: 'clarify', floors: this.store.floors(actor, input.instanceId) }
      }
      this.access.authorizeChatGroup(actor, {
        instanceId: input.instanceId,
        floorId: outcome.status === 'assigned' ? outcome.floorId : undefined
      })
      return outcome
    } finally {
      if (!old) {
        this.active.delete(key)
      }
    }
  }

  private async assign(
    actor: AgentActor,
    request: QuickRequest,
    typedBy?: AgentJournalTypedBy
  ): Promise<AgentQuickResult> {
    const { instanceId } = request

    const previous = this.store.previous(actor, request)
    let queued = previous
    if (!queued) {
      const floors = this.store.floors(actor, instanceId)
      const selected = request.followUp
        ? this.store.entry(this.store.locate(actor, { instanceId, assignmentId: request.followUp }))
        : undefined
      if (selected && !selected.chatId) {
        throw new AgentsError('unavailable', 'This topic has no assigned chat yet.')
      }
      const plan = planQuick(
        request,
        floors,
        this.store.list(actor, { instanceId, limit: 32 }).items,
        selected
      )
      if (!plan) {
        return { status: 'clarify', floors }
      }
      queued = this.repo.transaction(() => this.store.enqueue(actor, request, plan))
    }
    const target = this.store.target(queued)
    if (queued.local || queued.chat_id) {
      return { status: 'assigned', ...target }
    }
    const { floorId, assignmentId: id } = target
    const message = this.store.message(queued)
    const bot = this.access.authorizeChatGroup(actor, { instanceId, floorId })
    const pinned = str(queued.preferred_chat)
    const { prepareMerge, quickReply } = this.repo.ports.chats
    if (!prepareMerge || !quickReply) {
      this.store.setState(id, 'unavailable')
      return { status: 'busy' }
    }
    const group = this.repo.chats.page(
      bot,
      floorId ? 'lead' : 'home',
      floorId,
      0,
      Number.MAX_SAFE_INTEGER
    )
    const ordered = group.items
      .filter(
        (chat) =>
          (!pinned || chat.chatId === pinned) &&
          chat.instanceId === instanceId &&
          chat.floorId === floorId &&
          chat.role === (floorId ? 'lead' : 'home')
      )
      .toSorted((a, b) => Number(b.persisted) - Number(a.persisted) || a.ordinal - b.ordinal)
    this.store.setState(id, ordered.length ? 'queued' : 'unavailable')
    for (const candidate of ordered) {
      const { chatId } = candidate
      if (this.busy(chatId)) {
        continue
      }
      const release = this.repo.holdSend(chatId)
      try {
        await (candidate.persisted
          ? this.repo.exec.ensureInForce(instanceId)
          : this.chats.openChat(actor, { chatId }))
        const workerIds = this.workers(candidate)
        const validate = await prepareMerge([chatId, ...workerIds], [], chatId)
        const reservation = this.repo.transaction(() => {
          const fresh = this.store.locate(actor, { instanceId, assignmentId: id })
          if (fresh.chat_id) {
            return { previous: this.store.target(fresh) }
          }
          const chat = this.verify(actor, candidate)
          if (!previous && !request.home && !request.floorId && !pinned) {
            const latest = quickDestination(request, this.store.floors(actor, instanceId))
            if (latest.status !== 'ready' || latest.floor?.id !== floorId) {
              this.repo.db
                .prepare("DELETE FROM agents_quick_turn WHERE assignment_id=? AND state='queued'")
                .run(id)
              return { clarify: true as const }
            }
          }
          const position = this.position(chat, workerIds, validate)
          if (!position) {
            return null
          }
          const saved = this.store.reserve(fresh, chat, position)
          return { saved, workspaceId: chat.workspaceId }
        })
        if (!reservation) {
          continue
        }
        if (reservation.clarify) {
          return { status: 'clarify', floors: this.store.floors(actor, instanceId) }
        }
        if (reservation.previous) {
          return { status: 'assigned', ...reservation.previous }
        }
        const { assignmentId, messageId } = reservation.saved
        this.delivering.add(assignmentId)
        try {
          await this.repo.ports.chats.send({
            actor,
            botId: instanceId,
            chatId,
            text: message,
            quickTarget: { floorId, workspaceId: reservation.workspaceId },
            messageId,
            typedBy,
            beforeDelivery: () =>
              !this.repo.chatLocks.has(chatId) && Boolean(this.verify(actor, candidate))
          })
          this.store.delivered(assignmentId, true)
        } catch {
          // Admission can complete before its acknowledgement is lost. Keep this exact recipient.
          this.store.delivered(assignmentId, false)
        } finally {
          this.delivering.delete(assignmentId)
        }
        return {
          status: 'assigned',
          assignmentId,
          chatId,
          chatName: candidate.name,
          ...(floorId ? { floorId, floorName: target.floorName } : {})
        }
      } catch (error) {
        if (error instanceof AgentsError && error.code !== 'unavailable') {
          throw error
        }
        const fresh = this.store.locate(actor, { instanceId, assignmentId: id })
        if (fresh.chat_id) {
          return { status: 'assigned', ...this.store.target(fresh) }
        }
        this.store.setState(id, 'unavailable')
        return { status: 'busy' }
      } finally {
        release()
      }
    }
    return { status: 'busy' }
  }

  private busy(id: string): boolean {
    return this.repo.chatLocks.has(id) || this.repo.sendingChats.has(id)
  }

  private workers(chat: AgentChatInstance): string[] {
    if (!chat.floorId) {
      return []
    }
    return this.repo.chats
      .assignedWorkers(chat.instanceId, chat.floorId, [chat.chatId])
      .filter((worker) => worker.persisted)
      .map((worker) => worker.chatId)
  }

  private position(chat: AgentChatInstance, workerIds: string[], read: Guard) {
    const { chatId, instanceId, floorId } = chat
    if (this.repo.chatLocks.has(chatId) || this.repo.sendingChats.get(chatId) !== 1) {
      return null
    }
    if (
      JSON.stringify(workerIds) !== JSON.stringify(this.workers(chat)) ||
      workerIds.some((id) => this.busy(id) || read(id).busy)
    ) {
      return null
    }
    const dispatches = this.repo.ports.chats.dispatches?.(
      this.repo.chats.dispatchLeads(instanceId, floorId)
    )
    if (dispatches?.some((run) => run.chatId === chatId && !run.settled)) {
      return null
    }
    const state = read(chatId)
    const throughSessionId = state.throughSessionId ?? chatId
    if (
      state.busy ||
      !Number.isSafeInteger(state.throughSequence) ||
      state.throughSequence < 0 ||
      (this.repo.ports.chats.rootOf?.(throughSessionId) ?? throughSessionId) !== chatId
    ) {
      return null
    }
    return { throughSessionId, afterSequence: state.throughSequence }
  }

  private verify(actor: AgentActor, candidate: AgentChatInstance): AgentChatInstance {
    this.access.authorizeChatGroup(actor, candidate)
    const { chatId, instanceId } = candidate
    const current = this.repo.chats.find(chatId, instanceId)
    const location = this.repo.ports.chats.locationOf(chatId)
    if (
      !current ||
      current.chatId !== chatId ||
      !current.persisted ||
      current.role !== candidate.role ||
      current.floorId !== candidate.floorId ||
      this.repo.chats.isRetired(chatId) ||
      (location && current.workspaceId !== location)
    ) {
      throw new AgentsError('unavailable', 'The chat changed. Choose the destination again.')
    }
    return current
  }

  list(actor: AgentActor, input: AgentsQuickRpc['agents.quick.list'][0]) {
    return this.store.list(actor, input)
  }

  async status(
    actor: AgentActor,
    input: AgentsQuickRpc['agents.quick.status'][0]
  ): Promise<AgentQuickStatus> {
    return quickStatus(this.repo, this.chats, this.store, this.delivering, actor, input)
  }
}
