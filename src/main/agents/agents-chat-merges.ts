import { createHash } from 'node:crypto'
import type {
  AgentChatInstance,
  AgentChatMergeInput,
  AgentChatMergePreview,
  AgentChatMergeResult,
  AgentsChatRpc
} from '../../shared/agents/agents-contract'
import type SyncDatabase from '../sqlite/sync-database'
import type { AgentsChatStore } from './agents-chat-store'
import { AgentsError } from './agents-error'
import { AgentsMergeRequests, type MergeReceipt } from './agents-merge-requests'
import { AgentsMergedHistory, type AuthorizeMergeGroup, type Origin } from './agents-merged-history'
import type { AgentActor, AgentsPorts } from './agents-ports'

type Commit = AgentsChatRpc['agents.chat.merge'][0]
type Boundary = {
  authorize: AuthorizeMergeGroup
  busy: (id: string) => boolean
  open: (actor: AgentActor, chatId: string) => Promise<AgentChatInstance>
  indexIssues: (rows: Record<string, unknown>[]) => void
  transaction: <T>(write: () => T) => T
}
type Plan = {
  preview: AgentChatMergePreview
  destination: AgentChatInstance
  origins: Origin[]
  inherited: Origin[]
  needsOpen: boolean
}
type State = Awaited<ReturnType<NonNullable<AgentsPorts['chats']['prepareMerge']>>>

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function stale(): never {
  throw new AgentsError('unavailable', 'These chats changed. Review the merge again.')
}

function selectionOf(input: AgentChatMergeInput): AgentChatMergeInput {
  const sourceChatIds = input.sourceChatIds.toSorted()
  if (
    !sourceChatIds.length ||
    sourceChatIds.length > 1000 ||
    new Set(sourceChatIds).size !== sourceChatIds.length ||
    sourceChatIds.includes(input.destinationChatId) ||
    typeof input.quit !== 'boolean'
  ) {
    throw new AgentsError(
      'invalid_argument',
      'Choose distinct source chats and one other destination.'
    )
  }
  return {
    instanceId: input.instanceId,
    floorId: input.floorId,
    sourceChatIds,
    destinationChatId: input.destinationChatId,
    quit: input.quit
  }
}

export class AgentsChatMerges {
  readonly history: AgentsMergedHistory
  private readonly requests: AgentsMergeRequests

  constructor(
    private readonly db: SyncDatabase,
    private readonly ports: AgentsPorts,
    private readonly chats: AgentsChatStore,
    private readonly boundary: Boundary
  ) {
    this.history = new AgentsMergedHistory(db, ports, chats, boundary.authorize)
    this.requests = new AgentsMergeRequests(db, boundary.authorize)
  }

  private selection(actor: AgentActor, input: AgentChatMergeInput) {
    const bot = this.boundary.authorize(actor, input)
    const { floorId, sourceChatIds, destinationChatId, quit } = input
    const group = this.chats.page(
      bot,
      floorId ? 'lead' : 'home',
      floorId,
      0,
      Number.MAX_SAFE_INTEGER
    )
    const active = new Map(group.items.map((chat) => [chat.chatId, chat]))
    const resolve = (id: string) => {
      const chat = active.get(id)
      if (!chat || chat.chatId !== (this.ports.chats.rootOf?.(id) ?? id)) {
        throw new AgentsError('not_found', 'Chat not found in this group.')
      }
      const location = this.ports.chats.locationOf(id)
      if (location && (!chat.persisted || location !== chat.workspaceId)) {
        throw new AgentsError('unavailable', 'The stored chat workspace changed. Reopen the chat.')
      }
      return chat
    }
    const sources = sourceChatIds.map(resolve)
    const destination = resolve(destinationChatId)
    if (quit && sources.some((source) => source.main)) {
      throw new AgentsError(
        'invalid_argument',
        'The main chat must stay open. You can copy its context.'
      )
    }
    const workers =
      quit && floorId ? this.chats.assignedWorkers(bot.id, floorId, sourceChatIds) : []
    const touched = [...sources, destination, ...workers]
    const linkedAt =
      floorId &&
      this.db
        .prepare('SELECT linked_at FROM agents_floor_link WHERE instance_id = ? AND floor_id = ?')
        .get(bot.id, floorId)?.linked_at
    const groupRevision = digest([actor.userId, input, linkedAt, [...active.keys()]])
    return { groupRevision, before: group.total, sources, destination, touched, workers }
  }

  /** Only the asynchronous journal load may yield. The returned check runs under the writer lock. */
  private async prepare(actor: AgentActor, input: AgentChatMergeInput): Promise<() => Plan> {
    const initial = this.selection(actor, input)
    const stored = new Set(
      initial.touched.filter((chat) => chat.persisted).map((chat) => chat.chatId)
    )
    let read: State | undefined
    if (stored.size) {
      read = await this.ports.chats.prepareMerge?.(
        [...stored],
        input.quit ? input.sourceChatIds : []
      )
      if (!read) {
        throw new AgentsError(
          'unavailable',
          'Chat activity could not be verified. Try again later.'
        )
      }
    }
    return () => {
      const current = this.selection(actor, input)
      if (current.groupRevision !== initial.groupRevision) {
        stale()
      }
      const busy = new Set<string>()
      const positions = new Map<string, ReturnType<State>>()
      for (const chat of current.touched) {
        if (chat.persisted !== stored.has(chat.chatId)) {
          stale()
        }
        const state: ReturnType<State> = chat.persisted
          ? read!(chat.chatId)
          : { busy: false, throughSequence: 0 }
        const sessionId = state.throughSessionId ?? chat.chatId
        if ((this.ports.chats.rootOf?.(sessionId) ?? sessionId) !== chat.chatId) {
          stale()
        }
        if (!Number.isSafeInteger(state.throughSequence) || state.throughSequence < 0) {
          throw new AgentsError('unavailable', 'The chat journal is unavailable.')
        }
        if (state.busy || this.boundary.busy(chat.chatId)) {
          busy.add(chat.leadChatId ?? chat.chatId)
        }
        positions.set(chat.chatId, state)
      }
      const { before, destination, groupRevision, sources, workers } = current
      const origins = sources.map(({ chatId, name }) => {
        const pos = positions.get(chatId)!
        return {
          sourceChatId: chatId,
          sourceName: name,
          throughSessionId: pos.throughSessionId ?? chatId,
          throughSequence: pos.throughSequence
        }
      })
      const inherited = sources.flatMap(({ chatId }) => this.history.sources(input, chatId))
      const sourceIds = new Set(input.sourceChatIds)
      const dispatches =
        input.quit && this.ports.chats.dispatches
          ? this.ports.chats
              .dispatches(this.chats.dispatchLeads(input.instanceId, input.floorId))
              .filter((run) => run.chatId && sourceIds.has(run.chatId))
              .sort((a, b) => a.id.localeCompare(b.id))
          : []
      const workerIds = new Set(workers.map((worker) => worker.chatId))
      for (const run of dispatches) {
        if (!run.settled) {
          busy.add(run.chatId!)
        }
        if (run.workerSessionId) {
          workerIds.add(run.workerSessionId)
        }
      }
      const preview = {
        before,
        after: before - (input.quit ? origins.length : 0),
        workerCount: workerIds.size,
        busyChatIds: [...busy],
        groupRevision,
        revision: digest([groupRevision, origins, inherited, workers, dispatches])
      }
      return {
        preview,
        destination,
        origins,
        inherited,
        needsOpen:
          input.quit &&
          !destination.persisted &&
          (workerIds.size > 0 || sources.some((source) => source.persisted))
      }
    }
  }

  async preview(actor: AgentActor, input: AgentChatMergeInput): Promise<AgentChatMergePreview> {
    const check = await this.prepare(actor, selectionOf(input))
    return check().preview
  }

  async commit(actor: AgentActor, input: Commit): Promise<AgentChatMergeResult> {
    const selection = selectionOf(input)
    const fingerprint = digest([selection, input.revision])
    return this.requests.run(actor, selection, input.requestKey, fingerprint, (receipt) =>
      this.apply(actor, selection, input.revision, receipt)
    )
  }

  private async apply(
    actor: AgentActor,
    selection: AgentChatMergeInput,
    revision: string,
    receipt: MergeReceipt
  ): Promise<AgentChatMergeResult> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const check = await this.prepare(actor, selection)
      const result = this.boundary.transaction(() => {
        const replay = receipt.previous()
        if (replay) {
          return replay
        }
        const plan = check()
        if (plan.preview.busyChatIds.length) {
          throw new AgentsError(
            'unavailable',
            'A chat or worker is still busy. Try again after it finishes.'
          )
        }
        if (plan.preview.revision !== revision) {
          stale()
        }
        if (plan.needsOpen) {
          return null
        }
        const now = this.ports.now()
        const { sourceChatIds, destinationChatId, quit } = selection
        for (const origin of plan.inherited) {
          this.history.save(plan.destination, origin, false, false, now)
        }
        for (const origin of plan.origins) {
          this.history.save(plan.destination, origin, true, quit, now)
        }
        if (quit) {
          this.handoff(selection, plan.destination)
        }
        const saved = { sourceChatIds, destinationChatId, quit, after: plan.preview.after }
        receipt.save(saved, now)
        return saved
      })
      if (result) {
        return result
      }
      if (attempt === 0) {
        await this.boundary.open(actor, selection.destinationChatId)
      }
    }
    throw new AgentsError('unavailable', 'The destination could not be opened.')
  }

  private handoff(input: AgentChatMergeInput, destination: AgentChatInstance): void {
    const ids = JSON.stringify(input.sourceChatIds)
    if (input.floorId) {
      this.db
        .prepare(`
        UPDATE agents_parallel_chat SET lead_chat_id = ?
        WHERE instance_id = ? AND floor_id = ? AND role = 'worker'
          AND lead_chat_id IN (SELECT value FROM json_each(?))`)
        .run(destination.chatId, input.instanceId, input.floorId, ids)
    }
    const owned = `owner_bot_id = ? AND chat_id IN (SELECT value FROM json_each(?))
      AND status NOT IN ('done', 'canceled')`
    const args = [input.instanceId, ids]
    const missing = this.db
      .prepare(`
      SELECT uid, owner_bot_id, chat_id, made_by, created_at FROM items WHERE ${owned}
      AND NOT EXISTS (SELECT 1 FROM agents_issue WHERE item_uid = items.uid)`)
      .all(...args)
    if (missing.length) {
      this.boundary.indexIssues(missing)
    }
    const home = destination.role === 'home' && destination.main
    const source = home
      ? { kind: 'home', title: 'Home Chat' }
      : { kind: 'chat', title: destination.name }
    this.db
      .prepare(`
      UPDATE items SET chat_id = ?, source = ?, version = version + 1 WHERE ${owned}`)
      .run(destination.chatId, JSON.stringify(source), ...args)
  }
}
