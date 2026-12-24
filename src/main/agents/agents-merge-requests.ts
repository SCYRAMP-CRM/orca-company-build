import type { AgentChatMergeInput, AgentChatMergeResult } from '../../shared/agents/agents-contract'
import type SyncDatabase from '../sqlite/sync-database'
import { AgentsError } from './agents-error'
import type { AgentActor } from './agents-ports'
import type { AuthorizeMergeGroup } from './agents-merged-history'

export type MergeReceipt = {
  previous: () => AgentChatMergeResult | null
  save: (result: AgentChatMergeResult, now: number) => void
}

function conflict(): never {
  throw new AgentsError(
    'request_key_conflict',
    'That request key was used for a different request.'
  )
}

/** Only committed merges consume a request key. The receipt shares the handoff transaction. */
export class AgentsMergeRequests {
  private readonly inflight = new Map<
    string,
    { fingerprint: string; promise: Promise<AgentChatMergeResult> }
  >()

  constructor(
    private readonly db: SyncDatabase,
    private readonly authorize: AuthorizeMergeGroup
  ) {}

  async run(
    actor: AgentActor,
    selection: AgentChatMergeInput,
    requestKey: string,
    fingerprint: string,
    apply: (receipt: MergeReceipt) => Promise<AgentChatMergeResult>
  ): Promise<AgentChatMergeResult> {
    if (!requestKey?.trim() || requestKey.length > 200) {
      throw new AgentsError('invalid_argument', 'A request key is required.')
    }
    const previous = () => {
      this.authorize(actor, selection)
      const row = this.db
        .prepare(`
        SELECT fingerprint, result_json FROM agents_request
        WHERE actor_id = ? AND action = 'chat.merge' AND request_key = ?`)
        .get(actor.userId, requestKey)
      if (!row) {
        return null
      }
      if (row.fingerprint !== fingerprint) {
        conflict()
      }
      const result: AgentChatMergeResult = JSON.parse(String(row.result_json))
      if (
        !result ||
        result.destinationChatId !== selection.destinationChatId ||
        result.quit !== selection.quit ||
        !Number.isSafeInteger(result.after) ||
        result.after < 1 ||
        !Array.isArray(result.sourceChatIds) ||
        result.sourceChatIds.length !== selection.sourceChatIds.length ||
        result.sourceChatIds.some((id, i) => id !== selection.sourceChatIds[i])
      ) {
        throw new Error('Invalid saved merge receipt.')
      }
      return result
    }
    const prior = previous()
    if (prior) {
      return prior
    }
    const key = JSON.stringify([actor.userId, requestKey])
    const pending = this.inflight.get(key)
    if (pending) {
      if (pending.fingerprint !== fingerprint) {
        conflict()
      }
      const result = await pending.promise
      this.authorize(actor, selection)
      return result
    }
    const promise = apply({
      previous,
      save: (result, now) => {
        this.db
          .prepare(`
          INSERT INTO agents_request (actor_id, action, request_key, fingerprint, result_json, created_at)
          VALUES (?, 'chat.merge', ?, ?, ?, ?)`)
          .run(actor.userId, requestKey, fingerprint, JSON.stringify(result), now)
      }
    })
    this.inflight.set(key, { fingerprint, promise })
    try {
      return await promise
    } finally {
      this.inflight.delete(key)
    }
  }
}
