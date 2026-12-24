import { createHash, randomUUID } from 'node:crypto'
import { mintAgentSessionOperationId } from '../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import type {
  AgentChatInstance,
  AgentPage,
  AgentQuickEntry,
  AgentQuickInput,
  AgentsQuickRpc
} from '../../shared/agents/agents-contract'
import type { AgentsAccess } from './agents-access'
import { AgentsError } from './agents-error'
import type { AgentActor, AgentFloorLite } from './agents-ports'
import type { AgentsRepository } from './agents-repository'
import type { AgentsUsers } from './agents-users'
import { IMPORT_QUICK_SQL } from './agents-quick-schema'
import { quickBackground, type QuickPlan } from './agents-quick-context'

import { str, num, limitOf, offsetOf, cursorOf, type Row } from './agents-values'

import { QuickRecords, target, type QuickPosition, type QuickRequest } from './agents-quick-record'
const select = `SELECT t.*,q.chat_id,q.chat_name,q.session_id,q.after_sequence,q.message_id,q.delivery
  FROM agents_quick_turn t LEFT JOIN agents_quick q ON q.assignment_id=t.assignment_id`
const scope = 't.org_id=? AND t.actor_id=? AND t.instance_id=? AND t.owner_id=?'
const missing = () => new AgentsError('not_found', 'Quick question not found.')
export class AgentsQuickStore extends QuickRecords {
  constructor(
    repo: AgentsRepository,
    private readonly access: AgentsAccess,
    private readonly users: AgentsUsers
  ) {
    super(repo)
  }

  floors(actor: AgentActor, instanceId: string): AgentFloorLite[] {
    this.access.authorizeChatGroup(actor, { instanceId })
    const owner = this.users.actorOf(str(this.access.instanceRow(actor, instanceId).owner_user_id))
    if (!owner) {
      throw new AgentsError('not_found', 'Agent not found.')
    }
    const available: AgentFloorLite[] = []
    for (const row of this.repo.db
      .prepare(
        "SELECT floor_id FROM agents_floor_link WHERE instance_id = ? AND state = 'linked' ORDER BY floor_name COLLATE NOCASE, floor_id"
      )
      .all(instanceId)) {
      const id = str(row.floor_id)
      const floor = this.users.floorFor(id, actor)
      if (floor && (actor.userId === owner.userId || this.users.floorFor(id, owner))) {
        available.push({ id, name: floor.name })
      }
    }
    return available
  }

  private imported = false
  check(actor: AgentActor, input: Pick<AgentQuickInput, 'instanceId' | 'viewer'>) {
    const current = this.users.actorOf(actor.userId)
    const { viewer, instanceId } = input
    if (
      !current ||
      current.orgId !== actor.orgId ||
      current.role !== actor.role ||
      (viewer && (viewer.userId !== actor.userId || viewer.organizationId !== actor.orgId))
    ) {
      throw new AgentsError('revoked', 'Quick access changed. Check access again.')
    }
    this.access.authorizeChatGroup(actor, { instanceId })
    if (!this.imported) {
      this.repo.db.exec(IMPORT_QUICK_SQL)
      this.imported = true
    }
    return [
      actor.orgId,
      actor.userId,
      instanceId,
      str(this.access.instanceRow(actor, instanceId).owner_user_id)
    ]
  }

  locate(actor: AgentActor, input: AgentsQuickRpc['agents.quick.status'][0]) {
    const args = this.check(actor, input)
    const row = this.repo.db
      .prepare(`${select} WHERE ${scope} AND t.assignment_id=?`)
      .get(...args, input.assignmentId)
    if (!row) {
      throw missing()
    }
    this.authorize(actor, row)
    return row
  }

  private authorize(actor: AgentActor, row: Row) {
    const instanceId = str(row.instance_id)
    const floorId = target(row).floorId
    this.access.authorizeChatGroup(actor, { instanceId, floorId })
    if (row.chat_id) {
      const chat = this.repo.chats.find(str(row.chat_id), instanceId)
      if (
        !chat ||
        chat.chatId !== row.chat_id ||
        (this.repo.ports.chats.locationOf(chat.chatId) ?? chat.workspaceId) !== chat.workspaceId ||
        chat.floorId !== floorId ||
        chat.role !== (floorId ? 'lead' : 'home')
      ) {
        throw missing()
      }
    }
  }

  // Undefined is an ordinary chat send. A known but unverifiable Quick send gets no note.
  providerNote(
    actor: AgentActor | null,
    input: { instanceId: string; sessionId: string; messageId: string; text?: string }
  ): string | null | undefined {
    const { instanceId, sessionId, messageId } = input
    const original = this.repo.db
      .prepare('SELECT * FROM agents_quick WHERE message_id=?')
      .get(messageId)
    if (!original) {
      return undefined
    }
    if (
      !actor ||
      !input.text ||
      original.actor_id !== actor.userId ||
      original.instance_id !== instanceId ||
      original.session_id !== sessionId
    ) {
      return null
    }
    const row = this.locate(actor, { instanceId, assignmentId: str(original.assignment_id) })
    const chatId = str(row.chat_id)
    if (
      (this.repo.ports.chats.rootOf?.(sessionId) ?? sessionId) !== chatId ||
      this.repo.chats.isRetired(chatId) ||
      row.message_id !== messageId ||
      this.message(row) !== input.text ||
      !str(row.handoff_key).endsWith('.context')
    ) {
      return null
    }
    return this.text(row.handoff_key)
  }

  previous(actor: AgentActor, input: QuickRequest) {
    const args = this.check(actor, input)
    const row = this.repo.db
      .prepare(`${select} WHERE t.actor_id=? AND t.request_key=?`)
      .get(actor.userId, input.requestKey)
    if (!row) {
      if (input.retryId) {
        throw missing()
      }
      return null
    }
    if (
      row.org_id !== args[0] ||
      row.owner_id !== args[3] ||
      row.instance_id !== input.instanceId
    ) {
      throw missing()
    }
    this.authorize(actor, row)
    if (
      input.retryId
        ? row.assignment_id !== input.retryId || this.text(row.question_key) !== input.text
        : row.fingerprint !== input.fingerprint
    ) {
      throw new AgentsError(
        'request_key_conflict',
        'That request key was used for a different question.'
      )
    }
    return row
  }

  target(row: Row) {
    return target(row)
  }

  enqueue(actor: AgentActor, request: QuickRequest, plan: QuickPlan) {
    const args = this.check(actor, request)
    const { previous, floor, local } = plan
    if (previous && previous.floorId !== floor?.id) {
      throw missing()
    }
    const history = previous
      ? this.repo.db
          .prepare(
            `${select} WHERE ${
              scope
            } AND t.topic_id=? AND t.floor_id IS ? AND t.local=0 AND t.state IN ('complete','pending') ORDER BY t.seq DESC LIMIT 3`
          )
          .all(...args, previous.topicId, floor?.id ?? null)
          .map((row) => {
            this.authorize(actor, row)
            return this.entry(row)
          })
      : []
    const id = randomUUID()
    const owner = createHash('sha256').update(JSON.stringify(args)).digest('hex')
    const key = `users/${owner}/quick/${id}`
    this.repo.store.put(`${key}.txt`, request.text)
    const note = local ? null : quickBackground(plan, history)
    const handoffKey = note ? `${key}.context` : null
    if (note && handoffKey) {
      this.repo.store.put(handoffKey, note)
    }
    const now = this.repo.ports.now()
    this.repo.db
      .prepare(`INSERT INTO agents_quick_turn
      (org_id,actor_id,instance_id,owner_id,request_key,fingerprint,assignment_id,topic_id,question_key,
       handoff_key,floor_id,floor_name,preferred_chat,state,local,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'queued',?,?)`)
      .run(
        ...args,
        request.requestKey,
        request.fingerprint,
        id,
        previous?.topicId ?? id,
        `${key}.txt`,
        handoffKey,
        floor?.id ?? null,
        floor?.name ?? null,
        previous?.chatId ?? null,
        local ? 1 : 0,
        now
      )
    if (local) {
      this.complete(id, { role: 'assistant', id, text: local, createdAt: now })
    }
    return this.locate(actor, { instanceId: request.instanceId, assignmentId: id })
  }

  reserve(row: Row, chat: AgentChatInstance, position: QuickPosition) {
    const assignmentId = str(row.assignment_id)
    const messageId = mintAgentSessionOperationId(this.repo.ports.now())
    this.repo.db
      .prepare(`INSERT INTO agents_quick (assignment_id, actor_id, request_key, fingerprint, instance_id,
        floor_id, floor_name, chat_id, chat_name, session_id, after_sequence, message_id,
        question_key, delivery, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sending', ?)`)
      .run(
        assignmentId,
        str(row.actor_id),
        str(row.request_key),
        str(row.fingerprint),
        chat.instanceId,
        chat.floorId ?? null,
        chat.floorId ? str(row.floor_name) : null,
        chat.chatId,
        chat.name,
        position.throughSessionId,
        position.afterSequence,
        messageId,
        str(row.question_key),
        num(row.created_at)
      )
    this.setState(assignmentId, 'unknown')
    return { assignmentId, messageId }
  }

  list(
    actor: AgentActor,
    input: AgentsQuickRpc['agents.quick.list'][0]
  ): AgentPage<AgentQuickEntry> & { allowedFloors: string[] } {
    const args = this.check(actor, input)
    const allowedFloors = this.floors(actor, input.instanceId).map((f) => f.id)
    args.push(JSON.stringify(allowedFloors))
    const where = ` WHERE ${
      scope
    } AND (t.floor_id IS NULL OR t.floor_id IN (SELECT value FROM json_each(?)))${
      input.outstanding ? " AND t.state IN ('queued','unavailable','pending','unknown')" : ''
    }`
    const total = num(
      this.repo.db.prepare(`SELECT COUNT(*) AS n FROM agents_quick_turn t${where}`).get(...args)?.n
    )
    const before = offsetOf(input.cursor) || Number.MAX_SAFE_INTEGER
    const limit = limitOf(input.limit)
    const rows = this.repo.db
      .prepare(`${select + where} AND t.seq<? ORDER BY t.seq DESC LIMIT ?`)
      .all(...args, before, limit + 1)
    const items = rows.slice(0, limit).map((row) => {
      this.authorize(actor, row)
      return this.entry(row)
    })
    return {
      items,
      allowedFloors,
      total,
      ...(rows.length > limit ? { nextCursor: cursorOf(num(rows[limit - 1]?.seq)) } : {})
    }
  }
}
