import { AgentsError } from './agents-error'
import type { AgentActor, AgentBotLite } from './agents-ports'
import { str, templateAccessLevel } from './agents-values'
import type { Row } from './agents-values'
import type { AgentsRepository } from './agents-repository'
import type { AgentsUsers } from './agents-users'

export class AgentsAccess {
  constructor(
    private readonly repo: AgentsRepository,
    private readonly users: AgentsUsers
  ) {}

  /** The caller's level on a template, or null when it must look absent. */
  templateLevel(actor: AgentActor, row: Row): 'view' | 'use' | 'edit' | 'owner' | null {
    this.users.requireCurrent(actor)
    if (
      actor.role === 'owner' ||
      row.owner_user_id === actor.userId ||
      row.creator_user_id === actor.userId
    ) {
      return 'owner'
    }
    const rank = { view: 1, use: 2, edit: 3 } as const
    let best = 0
    for (const a of this.repo.db
      .prepare(
        `SELECT level FROM agents_template_access WHERE template_id = ? AND subject IN ('org', ?)`
      )
      .all(str(row.id), `user:${actor.userId}`)) {
      best = Math.max(best, rank[templateAccessLevel(a.level)])
    }
    return best === 3 ? 'edit' : best === 2 ? 'use' : best === 1 ? 'view' : null
  }

  visibleTemplate(actor: AgentActor, id: string | null): Row | null {
    if (!id) {
      return null
    }
    const row = this.repo.db.prepare('SELECT * FROM agents_template WHERE id = ?').get(id)
    return row && this.templateLevel(actor, row) ? row : null
  }

  templateVisibleSql(actor: AgentActor): { sql: string; args: string[] } {
    this.users.requireCurrent(actor)
    return {
      sql: `(t.origin != 'builtin' OR t.current_version > 1
        OR EXISTS (SELECT 1 FROM agents_instance i WHERE i.template_id = t.id)
        OR EXISTS (SELECT 1 FROM agents_issue a WHERE a.origin_template_id = t.id)
        OR EXISTS (SELECT 1 FROM agents_instance_exec e WHERE e.template_id = t.id)
        OR EXISTS (SELECT 1 FROM agents_template_access a WHERE a.template_id = t.id
                   AND (a.subject != 'org' OR a.level != 'use'))
        OR NOT EXISTS (SELECT 1 FROM agents_template_access a WHERE a.template_id = t.id))
        AND (? = 'owner' OR t.owner_user_id = ? OR t.creator_user_id = ?
        OR EXISTS (SELECT 1 FROM agents_template_access x WHERE x.template_id = t.id AND x.subject IN ('org', ?)))`,
      args: [actor.role, actor.userId, actor.userId, `user:${actor.userId}`]
    }
  }

  /** SQL that selects the instances a caller may see: owner role, owner, creator, or involved in an issue. */
  instanceVisibleSql(actor: AgentActor): { sql: string; args: string[] } {
    this.users.requireCurrent(actor)
    return {
      sql: `(i.gone = 0 AND (? = 'owner' OR i.owner_user_id = ? OR i.creator_user_id = ?
        OR EXISTS (SELECT 1 FROM agents_issue a JOIN items it ON it.uid = a.item_uid
                   WHERE it.owner_bot_id = i.bot_id AND a.creator_user_id = ?)
        OR EXISTS (SELECT 1 FROM agents_issue_participant p JOIN items it2 ON it2.uid = p.item_uid
                   WHERE p.kind = 'user' AND p.ref_id = ? AND it2.owner_bot_id = i.bot_id)))`,
      args: [actor.role, actor.userId, actor.userId, actor.userId, actor.userId]
    }
  }

  instanceRow(actor: AgentActor, instanceId: string): Row {
    if (
      actor.ownerSession &&
      (actor.ownerSession.instanceId !== instanceId || !this.users.bindingCurrent(actor))
    ) {
      throw new AgentsError('revoked', 'Your device is no longer authorized.')
    }
    const v = this.instanceVisibleSql(actor)
    const row = this.repo.db
      .prepare(`SELECT i.* FROM agents_instance i WHERE i.bot_id = ? AND ${v.sql}`)
      .get(instanceId, ...v.args)
    if (!row || (actor.ownerSession && row.owner_user_id !== actor.userId)) {
      throw new AgentsError('not_found', 'Agent not found.')
    }
    return row
  }

  canWriteInstance(actor: AgentActor, row: Row): boolean {
    return (
      actor.role === 'owner' ||
      row.owner_user_id === actor.userId ||
      row.creator_user_id === actor.userId
    )
  }

  grantedLinks(actor: AgentActor): { sql: string; args: string[] } {
    return actor.role === 'owner'
      ? { sql: '1', args: [] }
      : {
          sql: `EXISTS (SELECT 1 FROM agents_floor_grant g WHERE g.user_id = ? AND g.floor_id IN ('*', agents_floor_link.floor_id))`,
          args: [actor.userId]
        }
  }

  issueVisibleSql(actor: AgentActor): { sql: string; args: string[] } {
    return {
      sql: `(? = 'owner' OR a.creator_user_id = ?
        OR EXISTS (SELECT 1 FROM agents_issue_participant p WHERE p.item_uid = a.item_uid AND p.kind = 'user' AND p.ref_id = ?)
        OR it.owner_bot_id IN (SELECT bot_id FROM agents_instance WHERE owner_user_id = ? OR creator_user_id = ?)
        OR a.origin_instance_id IN (SELECT bot_id FROM agents_instance WHERE owner_user_id = ? OR creator_user_id = ?))`,
      args: [
        actor.role,
        actor.userId,
        actor.userId,
        actor.userId,
        actor.userId,
        actor.userId,
        actor.userId
      ]
    }
  }

  chatBot(actor: AgentActor, instanceId: string, floorId?: string): AgentBotLite {
    if (
      (actor.ownerSession && actor.ownerSession.instanceId !== instanceId) ||
      !this.users.bindingCurrent(actor)
    ) {
      throw new AgentsError('revoked', 'Your device is no longer authorized.')
    }
    const bot = this.repo.ports.bots.get(instanceId)
    const instance = this.instanceRow(actor, instanceId)
    if (
      !bot ||
      actor.orgId !== this.repo.organizationId ||
      (actor.role !== 'owner' && actor.userId !== instance.owner_user_id) ||
      (floorId && !this.users.linkedFor(actor, instanceId, floorId))
    ) {
      throw new AgentsError('not_found', 'Chat not found.')
    }
    return bot
  }

  authorizeChatGroup(
    actor: AgentActor,
    { instanceId, floorId }: { instanceId: string; floorId?: string }
  ): AgentBotLite {
    const bot = this.chatBot(actor, instanceId, floorId)
    const owner = this.users.actorOf(str(this.instanceRow(actor, instanceId).owner_user_id))
    if (
      !owner ||
      owner.orgId !== this.repo.organizationId ||
      (floorId && !this.users.linkedFor(owner, instanceId, floorId))
    ) {
      throw new AgentsError('not_found', 'Chat not found.')
    }
    return bot
  }
}
