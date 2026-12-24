import type { AgentIssue, AgentIssueFilter, AgentPage } from '../../shared/agents/agents-contract'
import { AGENT_ISSUE_STATUSES } from '../../shared/agents/agents-contract'
import { AgentsError } from './agents-error'
import type { AgentActor } from './agents-ports'
import { str, num, nullableStr, limitOf, offsetOf, cursorOf, like } from './agents-values'
import type { Row } from './agents-values'
import type { AgentsRepository } from './agents-repository'
import type { AgentsUsers } from './agents-users'
import type { AgentsAccess } from './agents-access'
import type { AgentsLegacy } from './agents-legacy'

const ISSUE_SELECT = `SELECT it.uid, it.number, it.title, it.description, it.status, it.owner_bot_id, it.updated_at,
      it.created_at AS item_created_at, a.creator_user_id, a.origin_chat_id, a.origin_instance_id, a.origin_template_id,
      a.origin_template_version, a.floor_id, a.floor_name, a.crm_project_id, a.crm_project_name
    FROM items it JOIN agents_issue a ON a.item_uid = it.uid`

export class AgentsIssues {
  constructor(
    private readonly repo: AgentsRepository,
    private readonly users: AgentsUsers,
    private readonly access: AgentsAccess,
    private readonly legacy: AgentsLegacy
  ) {}

  private issuesFromRows(actor: AgentActor, rows: Row[]): AgentIssue[] {
    if (rows.length === 0) {
      return []
    }
    const uids = rows.map((r) => str(r.uid))
    const marks = uids.map(() => '?').join(',')
    const people = this.repo.db
      .prepare(
        `SELECT * FROM agents_issue_participant WHERE item_uid IN (${marks}) ORDER BY added_at, ref_id`
      )
      .all(...uids)
    return rows.map((row) => {
      const originInstance = nullableStr(row.origin_instance_id)
      const originTemplate = nullableStr(row.origin_template_id)
      const tpl = this.access.visibleTemplate(actor, originTemplate)
      const assigneeId = str(row.owner_bot_id)
      const status = AGENT_ISSUE_STATUSES.find((value) => value === row.status)
      if (!status) {
        throw new AgentsError('unavailable', 'The stored goal status is invalid.')
      }
      const assigneeRow = this.repo.db
        .prepare('SELECT template_id FROM agents_instance WHERE bot_id = ?')
        .get(assigneeId)
      return {
        id: str(row.uid),
        number: num(row.number),
        title: str(row.title),
        description: nullableStr(row.description),
        status,
        creatorUserId: str(row.creator_user_id),
        creatorName: this.users.userName(str(row.creator_user_id)),
        origin: {
          chatId: nullableStr(row.origin_chat_id),
          instanceId: originInstance,
          instanceName: originInstance
            ? (this.repo.ports.bots.get(originInstance)?.name ?? null)
            : null,
          templateId: tpl ? originTemplate : null,
          templateName: tpl ? str(tpl.name) : null,
          templateVersion:
            !tpl || row.origin_template_version == null ? null : num(row.origin_template_version)
        },
        assignee: {
          instanceId: assigneeId,
          instanceName: this.repo.ports.bots.get(assigneeId)?.name ?? assigneeId,
          templateId: nullableStr(
            this.access.visibleTemplate(actor, nullableStr(assigneeRow?.template_id))?.id
          )
        },
        participants: people
          .filter((p) => p.item_uid === row.uid)
          .map((p) => ({
            kind: p.kind === 'user' ? ('user' as const) : ('instance' as const),
            id: str(p.ref_id),
            name:
              p.kind === 'user'
                ? this.users.userName(str(p.ref_id))
                : (this.repo.ports.bots.get(str(p.ref_id))?.name ?? str(p.ref_id)),
            addedAt: num(p.added_at)
          })),
        floor:
          row.floor_id == null
            ? null
            : { id: str(row.floor_id), name: nullableStr(row.floor_name) },
        crmProject:
          row.crm_project_id == null
            ? null
            : { id: str(row.crm_project_id), name: nullableStr(row.crm_project_name) },
        createdAt: num(row.item_created_at ?? row.created_at),
        updatedAt: num(row.updated_at)
      }
    })
  }

  listIssues(
    actor: AgentActor,
    input: { filter?: AgentIssueFilter; limit?: number; cursor?: string }
  ): AgentPage<AgentIssue> {
    this.legacy.catchUp()
    const f = input.filter ?? {}
    const v = this.access.issueVisibleSql(actor)
    const where = [v.sql]
    const args: (string | number)[] = [...v.args]
    const creator = f.creator === 'me' ? actor.userId : f.creatorUserId
    if (creator) {
      where.push('a.creator_user_id = ?')
      args.push(creator)
    }
    if (f.instanceId) {
      where.push('(it.owner_bot_id = ? OR a.origin_instance_id = ?)')
      args.push(f.instanceId, f.instanceId)
    }
    if (f.assigneeInstanceId) {
      where.push('it.owner_bot_id = ?')
      args.push(f.assigneeInstanceId)
    }
    if (f.templateId) {
      if (!this.access.visibleTemplate(actor, f.templateId)) {
        return { items: [], total: 0 }
      }
      where.push(
        `(a.origin_template_id = ? OR it.owner_bot_id IN (SELECT bot_id FROM agents_instance WHERE template_id = ?))`
      )
      args.push(f.templateId, f.templateId)
    }
    if (f.standalone) {
      where.push('a.floor_id IS NULL')
    } else if (f.floorId) {
      where.push('a.floor_id = ?')
      args.push(f.floorId)
    }
    if (f.crmProjectId) {
      where.push('a.crm_project_id = ?')
      args.push(f.crmProjectId)
    }
    if (f.status?.length) {
      where.push(`it.status IN (${f.status.map(() => '?').join(',')})`)
      args.push(...f.status)
    }
    if (f.query?.trim()) {
      const q = f.query.trim()
      where.push(`(it.title LIKE ? ESCAPE '\\' OR CAST(it.number AS TEXT) = ?)`)
      args.push(like(q), q)
    }
    const total = num(
      this.repo.db
        .prepare(
          `SELECT COUNT(*) AS n FROM items it JOIN agents_issue a ON a.item_uid = it.uid WHERE ${where.join(' AND ')}`
        )
        .get(...args)?.n
    )
    const limit = limitOf(input.limit)
    const offset = offsetOf(input.cursor)
    const rows = this.repo.db
      .prepare(
        `${ISSUE_SELECT} WHERE ${where.join(' AND ')} ORDER BY it.updated_at DESC, it.number DESC LIMIT ? OFFSET ?`
      )
      .all(...args, limit, offset)
    return {
      items: this.issuesFromRows(actor, rows),
      total,
      ...(offset + rows.length < total ? { nextCursor: cursorOf(offset + rows.length) } : {})
    }
  }

  getIssue(actor: AgentActor, issueId: string): AgentIssue {
    this.legacy.catchUp()
    const v = this.access.issueVisibleSql(actor)
    const row = this.repo.db
      .prepare(`${ISSUE_SELECT} WHERE it.uid = ? AND ${v.sql}`)
      .get(issueId, ...v.args)
    if (!row) {
      throw new AgentsError('not_found', 'Goal not found.')
    }
    return this.issuesFromRows(actor, [row])[0]!
  }
}
