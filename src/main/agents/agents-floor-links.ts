import type {
  AgentFloorChat,
  AgentFloorLink,
  AgentInstanceSummary,
  AgentPage
} from '../../shared/agents/agents-contract'
import { AgentsError } from './agents-error'
import { satelliteWorkspacePairs } from './agents-chat-store'
import type { AgentActor } from './agents-ports'
import {
  str,
  num,
  nullableStr,
  limitOf,
  offsetOf,
  cursorOf,
  like,
  floorChatId
} from './agents-values'
import type { Row } from './agents-values'
import type { AgentsRepository } from './agents-repository'
import type { AgentsUsers } from './agents-users'
import type { AgentsAccess } from './agents-access'
import type { AgentsInstances } from './agents-instances'

export class AgentsFloorLinks {
  constructor(
    private readonly repo: AgentsRepository,
    private readonly users: AgentsUsers,
    private readonly access: AgentsAccess,
    private readonly instances: AgentsInstances
  ) {}

  floorIdOf(input: { floorId?: string | null; projectId?: string | null }): string {
    const a = input.floorId?.trim() || null
    const b = input.projectId?.trim() || null
    if (a && b && a !== b) {
      throw new AgentsError('floor_id_conflict', 'floorId and projectId name different floors.')
    }
    const id = a ?? b
    if (!id) {
      throw new AgentsError('invalid_argument', 'A floor id is required.')
    }
    return id
  }

  chatRow(instanceId: string, floorId: string): AgentFloorChat | null {
    const row = this.repo.db
      .prepare('SELECT * FROM agents_floor_chat WHERE instance_id = ? AND floor_id = ?')
      .get(instanceId, floorId)
    if (!row) {
      return null
    }
    return {
      chatId: str(row.chat_id),
      name: str(row.name),
      instanceId,
      instanceName:
        this.repo.ports.bots.get(instanceId)?.name ??
        str(
          this.repo.db.prepare('SELECT name FROM agents_instance WHERE bot_id = ?').get(instanceId)
            ?.name
        ),
      floorId,
      persisted: num(row.persisted) === 1,
      workspaceId: this.floorWorkspaceKey(instanceId, floorId),
      createdAt: num(row.created_at)
    }
  }

  /** Every Floor-scoped workspace and the instance it belongs to, so the host can list their chats under the instance. */
  satellitePairs(): [string, string][] {
    return satelliteWorkspacePairs(this.repo.db)
  }

  /** The Floor-scoped workspace of this pair (`folder:<id>`), or null until the chat is first opened or written in. */
  floorWorkspaceKey(instanceId: string, floorId: string): string | null {
    const row = this.repo.db
      .prepare(
        'SELECT folder_workspace_id FROM agents_floor_workspace WHERE instance_id = ? AND floor_id = ?'
      )
      .get(instanceId, floorId)
    return row ? `folder:${str(row.folder_workspace_id)}` : null
  }

  private linkOf(row: Row, showChat: boolean): AgentFloorLink {
    const instanceId = str(row.instance_id)
    const floorId = str(row.floor_id)
    return {
      instanceId,
      floorId,
      floorName: nullableStr(row.floor_name),
      state: row.state === 'linked' ? 'linked' : 'unlinked',
      linkedAt: num(row.linked_at),
      unlinkedAt: row.unlinked_at == null ? null : num(row.unlinked_at),
      chat: showChat ? this.chatRow(instanceId, floorId) : null
    }
  }

  readLink(actor: AgentActor, instanceId: string, floorId: string): AgentFloorLink {
    if (!this.users.bindingCurrent(actor) || !this.users.floorFor(floorId, actor)) {
      throw new AgentsError('not_found', 'Floor not found.')
    }
    const instance = this.access.instanceRow(actor, instanceId)
    const row = this.repo.db
      .prepare('SELECT * FROM agents_floor_link WHERE instance_id = ? AND floor_id = ?')
      .get(instanceId, floorId)
    if (!row) {
      throw new AgentsError('not_found', 'That agent is not linked to that floor.')
    }
    return this.linkOf(row, actor.role === 'owner' || actor.userId === instance.owner_user_id)
  }

  /** Refreshes the stored names of one page of links from the live Floor, lazily and boundedly. */
  private refreshNames(actor: AgentActor, rows: Row[]): void {
    for (const row of rows) {
      const floor = this.users.floorFor(str(row.floor_id), actor)
      if (floor && floor.name !== nullableStr(row.floor_name)) {
        this.repo.db
          .prepare(
            'UPDATE agents_floor_link SET floor_name = ? WHERE instance_id = ? AND floor_id = ?'
          )
          .run(floor.name, str(row.instance_id), str(row.floor_id))
        row.floor_name = floor.name
      }
    }
  }

  listFloorsForInstance(
    actor: AgentActor,
    input: {
      instanceId: string
      query?: string
      includeUnlinked?: boolean
      limit?: number
      cursor?: string
    }
  ): AgentPage<AgentFloorLink> {
    const instance = this.access.instanceRow(actor, input.instanceId)
    const grants = this.access.grantedLinks(actor)
    const showChat = actor.role === 'owner' || actor.userId === instance.owner_user_id
    const where = ['instance_id = ?', grants.sql]
    const args: (string | number)[] = [input.instanceId, ...grants.args]
    if (!input.includeUnlinked) {
      where.push(`state = 'linked'`)
    }
    if (input.query?.trim()) {
      where.push(`floor_name LIKE ? ESCAPE '\\'`)
      args.push(like(input.query.trim()))
    }
    const total = num(
      this.repo.db
        .prepare(`SELECT COUNT(*) AS n FROM agents_floor_link WHERE ${where.join(' AND ')}`)
        .get(...args)?.n
    )
    const limit = limitOf(input.limit)
    const offset = offsetOf(input.cursor)
    const rows = this.repo.db
      .prepare(
        `SELECT * FROM agents_floor_link WHERE ${where.join(' AND ')} ORDER BY floor_name COLLATE NOCASE, floor_id LIMIT ? OFFSET ?`
      )
      .all(...args, limit, offset)
    this.refreshNames(actor, rows)
    return {
      items: rows.map((r) => this.linkOf(r, showChat)),
      total,
      ...(offset + rows.length < total ? { nextCursor: cursorOf(offset + rows.length) } : {})
    }
  }

  listInstancesForFloor(
    actor: AgentActor,
    input: { floorId?: string; projectId?: string; query?: string; limit?: number; cursor?: string }
  ): AgentPage<AgentInstanceSummary & { link: AgentFloorLink }> {
    const floorId = this.floorIdOf(input)
    if (!this.users.floorFor(floorId, actor)) {
      throw new AgentsError('not_found', 'Floor not found.')
    }
    const v = this.access.instanceVisibleSql(actor)
    const where = [`l.floor_id = ?`, `l.state = 'linked'`, v.sql]
    const args: (string | number)[] = [floorId, ...v.args]
    if (input.query?.trim()) {
      where.push(`i.name LIKE ? ESCAPE '\\'`)
      args.push(like(input.query.trim()))
    }
    const from = `agents_floor_link l JOIN agents_instance i ON i.bot_id = l.instance_id WHERE ${where.join(' AND ')}`
    const total = num(this.repo.db.prepare(`SELECT COUNT(*) AS n FROM ${from}`).get(...args)?.n)
    const limit = limitOf(input.limit)
    const offset = offsetOf(input.cursor)
    const rows = this.repo.db
      .prepare(
        `SELECT i.*, l.floor_id AS l_floor FROM ${from} ORDER BY i.name COLLATE NOCASE, i.bot_id LIMIT ? OFFSET ?`
      )
      .all(...args, limit, offset)
    return {
      items: rows.map((r) => ({
        ...this.instances.instanceSummary(actor, r),
        link: this.readLink(actor, str(r.bot_id), floorId)
      })),
      total,
      ...(offset + rows.length < total ? { nextCursor: cursorOf(offset + rows.length) } : {})
    }
  }

  /** The durable link and the chat's row: no session, no workspace. This is all an assignment does, however many Floors. */
  linkFloorOnly(instanceId: string, floorId: string, floorName: string): AgentFloorChat {
    const chatId = floorChatId(instanceId, floorId)
    const now = this.repo.ports.now()
    this.repo.transaction(() => {
      this.repo.db
        .prepare(
          `INSERT INTO agents_floor_link (instance_id, floor_id, floor_name, state, linked_at) VALUES (?, ?, ?, 'linked', ?)
           ON CONFLICT(instance_id, floor_id) DO UPDATE SET state = 'linked', unlinked_at = NULL, floor_name = excluded.floor_name,
             linked_at = CASE WHEN agents_floor_link.state = 'linked' THEN agents_floor_link.linked_at ELSE excluded.linked_at END`
        )
        .run(instanceId, floorId, floorName, now)
      this.repo.db
        .prepare(
          `INSERT OR IGNORE INTO agents_floor_chat (instance_id, floor_id, chat_id, name, persisted, created_at) VALUES (?, ?, ?, ?, 0, ?)`
        )
        .run(instanceId, floorId, chatId, floorName, now)
    })
    // A rename of the Floor renames its chat: keep the stored name current.
    this.repo.db
      .prepare('UPDATE agents_floor_chat SET name = ? WHERE instance_id = ? AND floor_id = ?')
      .run(floorName, instanceId, floorId)
    return this.chatRow(instanceId, floorId)!
  }
}
