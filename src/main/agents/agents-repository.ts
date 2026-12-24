import { createHash } from 'node:crypto'
import type SyncDatabase from '../sqlite/sync-database'
import { AgentsError } from './agents-error'
import { AgentsChatStore } from './agents-chat-store'
import { AgentsExecution } from './agents-execution'
import type { AgentsObjectStore } from './agents-object-store'
import type { AgentActor, AgentsPorts } from './agents-ports'
import { str, isAgentRecord } from './agents-values'

/** One transaction boundary and one request journal per host. */
export class AgentsRepository {
  private readonly inflight = new Map<string, { fp: string; result: Promise<string> }>()
  readonly chatLocks = new Map<string, Promise<unknown>>()
  readonly sendingChats = new Map<string, number>()
  readonly exec: AgentsExecution
  readonly chats: AgentsChatStore
  creating = 0

  constructor(
    readonly db: SyncDatabase,
    readonly store: AgentsObjectStore,
    readonly ports: AgentsPorts,
    readonly organizationId: string
  ) {
    this.exec = new AgentsExecution(db, store, ports)
    this.chats = new AgentsChatStore(db, ports)
  }

  transaction<T>(write: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = write()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  holdSend(chatId: string): () => void {
    this.sendingChats.set(chatId, (this.sendingChats.get(chatId) ?? 0) + 1)
    return () => {
      const remaining = this.sendingChats.get(chatId)! - 1
      if (remaining) {
        this.sendingChats.set(chatId, remaining)
      } else {
        this.sendingChats.delete(chatId)
      }
    }
  }

  /** A retry must have the host's original timestamp even across a worker restart. */
  sendOperationId(actorId: string, requestKey: string): string {
    const row = this.db
      .prepare(
        "SELECT created_at FROM agents_request WHERE actor_id = ? AND action = 'chat.send' AND request_key = ?"
      )
      .get(actorId, requestKey)
    if (!row || !Number.isSafeInteger(row.created_at)) {
      throw new AgentsError('unavailable', 'The original message request could not be verified.')
    }
    const digest = createHash('sha256')
      .update(JSON.stringify(['agents.chat.send', this.organizationId, actorId, requestKey]))
      .digest('hex')
      .slice(0, 32)
    return `${String(row.created_at).padStart(13, '0')}-${digest}`
  }

  /**
   * One request key per actor and action. A retry with the same fingerprint returns the first outcome's id
   * (the caller reloads and re-authorizes it); a different fingerprint is refused. Concurrent identical
   * requests in this process share one run.
   */
  async idempotent<T>(
    actor: AgentActor,
    action: string,
    key: string | undefined,
    fingerprint: unknown,
    run: (state: {
      remember: (id: string) => void
      pendingInstance: string | null
      reserveInstance: () => void
      checkpointInstance: (id: string) => void
    }) => Promise<string>,
    load: (id: string) => T
  ): Promise<T> {
    if (!key || key.length > 200) {
      throw new AgentsError('invalid_argument', 'requestKey is required.')
    }
    const fp = createHash('sha256').update(JSON.stringify(fingerprint)).digest('hex')
    const flight = `${actor.userId}\0${action}\0${key}`
    const existing = this.inflight.get(flight)
    if (existing) {
      if (existing.fp !== fp) {
        throw new AgentsError(
          'request_key_conflict',
          'That request key was used for a different request.'
        )
      }
      return load(await existing.result)
    }
    const promise = (async () => {
      const found = this.db
        .prepare(
          'SELECT fingerprint, result_json FROM agents_request WHERE actor_id = ? AND action = ? AND request_key = ?'
        )
        .get(actor.userId, action, key)
      if (found && str(found.fingerprint) !== fp) {
        throw new AgentsError(
          'request_key_conflict',
          'That request key was used for a different request.'
        )
      }
      let pendingInstance: string | null = null
      if (found?.result_json != null) {
        const receipt: unknown = JSON.parse(str(found.result_json))
        if (isAgentRecord(receipt) && typeof receipt.id === 'string' && receipt.id) {
          // Done before: never run it again. Reload and re-authorize.
          return receipt.id
        }
        if (
          action !== 'instances.create' ||
          !isAgentRecord(receipt) ||
          typeof receipt.pendingInstance !== 'string' ||
          !receipt.pendingInstance
        ) {
          // A lost acknowledgement from the host is ambiguous. Do not allocate a second bot.
          throw new AgentsError('unavailable', 'The previous request could not be verified.')
        }
        pendingInstance = receipt.pendingInstance
      }
      if (!found) {
        this.db
          .prepare(
            `INSERT OR IGNORE INTO agents_request (actor_id, action, request_key, fingerprint, result_json, created_at) VALUES (?, ?, ?, ?, NULL, ?)`
          )
          .run(actor.userId, action, key, fp, this.ports.now())
      }
      const writeReceipt = (receipt: object, reserve = false) => {
        const result = this.db
          .prepare(
            `UPDATE agents_request SET result_json = ? WHERE actor_id = ? AND action = ? AND request_key = ? AND fingerprint = ?${reserve ? ' AND result_json IS NULL' : ''}`
          )
          .run(JSON.stringify(receipt), actor.userId, action, key, fp)
        if (result.changes !== 1) {
          throw new AgentsError('unavailable', 'The previous request could not be verified.')
        }
      }
      let remembered: string | null = null
      const finished = await run({
        remember: (id) => {
          writeReceipt({ id })
          remembered = id
        },
        pendingInstance,
        reserveInstance: () => writeReceipt({ allocating: true }, true),
        checkpointInstance: (id) => writeReceipt({ pendingInstance: id })
      })
      if (finished !== remembered) {
        writeReceipt({ id: finished })
      }
      return finished
    })()
    this.inflight.set(flight, { fp, result: promise })
    try {
      return load(await promise)
    } finally {
      this.inflight.delete(flight)
    }
  }
}
