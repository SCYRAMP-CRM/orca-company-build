import { createHash } from 'node:crypto'
import type { AgentActor } from './agents-ports'
import type { AgentsUsers } from './agents-users'
import type { AgentsRepository } from './agents-repository'
import type {
  MaintenanceRequest,
  MaintenanceResult
} from '../../shared/agents/owner-template-maintenance'
import { AgentsError } from './agents-error'
import { originTable, originTriggers } from './agents-private-origin-schema'
import { isAgentRecord, str } from './agents-values'

type Db = AgentsRepository['db']
const key = (botId: string) => `private-origin-v2:${botId}`
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
function requireMatch(ok: unknown): asserts ok {
  if (!ok) {
    throw new AgentsError('template_changed', 'Review the private item and original creator again.')
  }
}
function schema(db: Db) {
  for (const sql of [originTable, ...originTriggers]) {
    const name = sql.split(' ')[2]!
    requireMatch(db.prepare('SELECT sql FROM sqlite_schema WHERE name=?').get(name)?.sql === sql)
  }
}
function inspect(repo: AgentsRepository, actor: AgentActor, botId: string, uid: string) {
  const db = repo.db
  requireMatch(
    actor.role === 'owner' &&
      !actor.deviceId &&
      !actor.ownerSession &&
      actor.orgId === repo.organizationId
  )
  const owners = db.prepare("SELECT * FROM agents_user WHERE role='owner'").all()
  const owner = owners[0]
  requireMatch(
    owners.length === 1 && owner?.user_id === actor.userId && owner.org_id === actor.orgId
  )
  const bot = repo.ports.bots.get(botId)
  const instance = db
    .prepare('SELECT * FROM agents_instance WHERE bot_id=? AND legacy=1 AND gone=0')
    .get(botId)
  requireMatch(
    instance &&
      bot &&
      bot.id === botId &&
      !bot.templateId &&
      instance.name === bot.name &&
      instance.engine === bot.agent &&
      instance.owner_user_id === actor.userId &&
      instance.creator_user_id === actor.userId
  )
  const item = db
    .prepare(
      'SELECT uid,owner_bot_id,chat_id,created_at,made_by,acts_for_accounts,version,status,last_event_id FROM items WHERE uid=?'
    )
    .get(uid)
  requireMatch(
    item &&
      item.owner_bot_id === botId &&
      typeof item.chat_id === 'string' &&
      item.chat_id &&
      !item.acts_for_accounts
  )
  const chat = repo.chats.find(item.chat_id, botId)
  requireMatch(
    chat?.role === 'home' &&
      chat.chatId === item.chat_id &&
      chat.instanceId === botId &&
      !chat.floorId &&
      !repo.chats.isRetired(chat.chatId)
  )
  const made = db
    .prepare("SELECT id,actor,created_at FROM item_events WHERE item_uid=? AND kind='made'")
    .all(uid)
  const event = made[0]
  requireMatch(made.length === 1 && event && event.created_at === item.created_at)
  const by: unknown = JSON.parse(str(event.actor))
  requireMatch(
    isAgentRecord(by) && by.kind === 'bot' && by.botId === botId && by.chatId === item.chat_id
  )
  if (item.made_by) {
    const from: unknown = JSON.parse(str(item.made_by))
    requireMatch(isAgentRecord(from) && from.botId === by.botId && from.chatId === by.chatId)
  }
  requireMatch(!db.prepare('SELECT 1 FROM agents_issue_participant WHERE item_uid=?').get(uid))
  requireMatch(!db.prepare('SELECT 1 FROM agents_instance_exec WHERE instance_id=?').get(botId))
  const witness = digest([
    'v2',
    actor.orgId,
    actor.userId,
    botId,
    bot.createdAt,
    bot.folderWorkspaceId,
    bot.chatSessionId,
    bot.agent,
    uid,
    event,
    item.made_by
  ])
  const policy = digest([actor.userId, actor.orgId, botId, bot.createdAt])
  const existing = db.prepare('SELECT value FROM agents_meta WHERE key=?').get(key(botId))
  if (existing) {
    requireMatch(existing.value === policy)
  }
  const hold = db.prepare('SELECT * FROM agents_private_origin WHERE item_uid=?').get(uid)
  if (hold) {
    requireMatch(
      existing &&
        hold.instance_id === botId &&
        hold.made_event === event.id &&
        hold.creator_user_id === actor.userId &&
        hold.origin_chat_id === item.chat_id &&
        hold.original_time === item.created_at &&
        !hold.finishing &&
        !hold.pending_json &&
        (hold.reviewed === null || hold.reviewed === witness)
    )
  }
  return { bot, item, instance, event, hold, existing, policy, witness }
}

export function reviewPrivateItem(
  repo: AgentsRepository,
  users: AgentsUsers,
  owner: AgentActor,
  { manifest, action, review }: MaintenanceRequest
): MaintenanceResult {
  return repo.transaction(() => {
    users.requireOwner(owner)
    users.requireCurrent(owner)
    const target = manifest.targets[0]
    const uid = manifest.itemUids?.[0]
    requireMatch(
      !repo.creating &&
        target &&
        uid &&
        manifest.itemUids?.length === 1 &&
        manifest.targets.length === 1 &&
        (action === 'protect-item' || action === 'index-protected')
    )
    const db = repo.db
    schema(db)
    const botId = target.instanceId
    const { instance, bot, hold, item, event, policy, witness, existing } = inspect(
      repo,
      owner,
      botId,
      uid
    )
    requireMatch(bot.name === target.expectedName)
    const issue = db.prepare('SELECT * FROM agents_issue WHERE item_uid=?').get(uid)
    const protect = action === 'protect-item'
    const source = hold ?? issue
    const templateId = hold ? hold.template_id : (issue?.origin_template_id ?? null)
    const version = hold ? hold.template_version : (issue?.origin_template_version ?? null)
    requireMatch((templateId === null) === (version === null))
    if (hold && hold.reviewed) {
      requireMatch(templateId === null)
    }
    if (protect) {
      requireMatch(
        !issue &&
          instance.template_id === null &&
          instance.template_version === null &&
          templateId === null
      )
    } else {
      requireMatch(existing && source && !!hold !== !!issue)
      if (issue) {
        requireMatch(
          issue.creator_user_id === owner.userId &&
            issue.origin_instance_id === botId &&
            issue.origin_chat_id === item.chat_id &&
            issue.created_at === item.created_at &&
            issue.floor_id === null &&
            issue.floor_name === null &&
            issue.crm_project_id === null &&
            issue.crm_project_name === null
        )
      }
      if (templateId !== null) {
        requireMatch(
          db
            .prepare('SELECT 1 FROM agents_template_version WHERE template_id=? AND version=?')
            .get(str(templateId), Number(version))
        )
      }
    }
    const reviewId = digest([
      action,
      policy,
      witness,
      item,
      instance.name,
      instance.template_id,
      instance.template_version,
      templateId,
      version
    ])
    const done = protect ? !!hold?.reviewed : !!issue
    if (!review.dryRun) {
      requireMatch(review.confirm === reviewId)
      if (protect && !done) {
        if (!existing) {
          db.prepare('INSERT INTO agents_meta(key,value) VALUES(?,?)').run(key(botId), policy)
        }
        if (hold) {
          db.prepare('UPDATE agents_private_origin SET reviewed=? WHERE item_uid=?').run(
            witness,
            uid
          )
        } else {
          db.prepare(`INSERT INTO agents_private_origin(item_uid,instance_id,made_event,creator_user_id,
         origin_chat_id,original_time,reviewed) VALUES (?,?,?,?,?,?,?)`).run(
            uid,
            botId,
            Number(event.id),
            owner.userId,
            str(item.chat_id),
            Number(item.created_at),
            witness
          )
        }
      }
      if (!protect && !done) {
        requireMatch(
          db.prepare('DELETE FROM agents_private_origin WHERE item_uid=?').run(uid).changes === 1
        )
        requireMatch(
          db
            .prepare(`INSERT INTO agents_issue(item_uid,creator_user_id,origin_chat_id,origin_instance_id,
         origin_template_id,origin_template_version,floor_id,created_at) VALUES(?,?,?,?,?,?,NULL,?)`)
            .run(
              uid,
              owner.userId,
              str(item.chat_id),
              botId,
              templateId == null ? null : str(templateId),
              version == null ? null : Number(version),
              Number(item.created_at)
            ).changes === 1
        )
      }
    }
    return {
      action,
      dryRun: review.dryRun,
      ...(review.dryRun ? { reviewId } : {}),
      rows: [
        {
          instanceId: bot.id,
          expectedName: bot.name,
          engine: bot.agent,
          itemCount: 1,
          change: protect
            ? done
              ? 'already-protected'
              : 'protected'
            : done
              ? 'already-indexed'
              : 'indexed'
        }
      ]
    }
  })
}
