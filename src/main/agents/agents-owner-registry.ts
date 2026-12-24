import { createHash } from 'node:crypto'
import type { AgentTemplateContent } from '../../shared/agents/agents-contract'
import type {
  MaintenanceRequest,
  MaintenanceResult
} from '../../shared/agents/owner-template-maintenance'
import { AgentsError } from './agents-error'
import { templateContentKey } from './agents-object-store'
import { reviewOwnerTemplates } from './agents-owner-template-review'
import type { AgentActor, AgentBotLite } from './agents-ports'
import type { AgentsRepository } from './agents-repository'
import type { AgentsUsers } from './agents-users'
import { deterministicId } from './agents-values'

function changed(): never {
  throw new AgentsError('template_changed', 'Review the selected bot and its registration again.')
}

type Operation = {
  change: MaintenanceResult['rows'][number]['change']
  apply?: () => void
}

// Only an existing roster ID with its own workspace and primary Home can be registered.
// No global scan for work, grants, provider initialization, Floor creation or chat creation.
function register(
  repo: AgentsRepository,
  owner: AgentActor,
  bot: AgentBotLite,
  manifest: MaintenanceRequest['manifest']
): Operation {
  const pin = manifest.registration
  if (
    !pin ||
    pin.engine !== bot.agent ||
    bot.folderWorkspaceId !== pin.workspaceId ||
    bot.createdAt !== pin.createdAt ||
    bot.chatSessionId !== pin.homeChatId ||
    bot.projectId ||
    bot.templateId ||
    repo.chats.isRetired(pin.homeChatId)
  ) {
    changed()
  }
  const peers = repo.ports.bots.list()
  if (
    peers.filter((b) => b.id === bot.id).length !== 1 ||
    peers.some(
      (b) =>
        b.id !== bot.id &&
        (b.chatSessionId === pin.homeChatId || b.folderWorkspaceId === pin.workspaceId)
    )
  ) {
    changed()
  }
  const home = repo.chats.find(pin.homeChatId, bot.id)
  if (
    !home ||
    !home.main ||
    home.role !== 'home' ||
    home.floorId ||
    home.instanceId !== bot.id ||
    home.chatId !== pin.homeChatId ||
    home.workspaceId !== `folder:${pin.workspaceId}`
  ) {
    changed()
  }
  const db = repo.db
  const row = db.prepare('SELECT * FROM agents_instance WHERE bot_id=?').get(bot.id)
  if (row) {
    if (
      row.owner_user_id !== owner.userId ||
      row.creator_user_id !== owner.userId ||
      row.gone !== 0 ||
      row.legacy !== 1 ||
      row.name !== bot.name ||
      row.engine !== bot.agent ||
      row.created_at !== bot.createdAt
    ) {
      changed()
    }
    return { change: 'already-registered' }
  }
  if (
    db.prepare('SELECT 1 FROM items WHERE owner_bot_id=?').get(bot.id) ||
    db.prepare('SELECT 1 FROM agents_issue WHERE origin_instance_id=?').get(bot.id) ||
    db.prepare('SELECT 1 FROM agents_floor_link WHERE instance_id=?').get(bot.id) ||
    db.prepare('SELECT 1 FROM agents_instance_exec WHERE instance_id=?').get(bot.id)
  ) {
    changed()
  }
  return {
    change: 'registered',
    apply: () => {
      db.prepare(`INSERT INTO agents_instance
       (bot_id,name,engine,template_id,template_version,creator_user_id,owner_user_id,legacy,created_at)
       VALUES (?,?,?,NULL,NULL,?,?,1,?)`).run(
        bot.id,
        bot.name,
        bot.agent,
        owner.userId,
        owner.userId,
        bot.createdAt
      )
    }
  }
}

// A separate post-rename operation for the one owner-private template anchored to this bot.
// Neither its versions nor its historic references move to another identity.
function syncName(
  repo: AgentsRepository,
  owner: AgentActor,
  bot: AgentBotLite,
  manifest: MaintenanceRequest['manifest']
): Operation {
  const pin = manifest.rename
  const tid = deterministicId(
    'tpl',
    owner,
    'owner-templates',
    JSON.stringify([owner.orgId, bot.id])
  )
  if (!pin || pin.templateId !== tid || pin.previousName === bot.name || bot.templateId) {
    changed()
  }
  const db = repo.db
  const template = db
    .prepare(`SELECT t.name FROM agents_template t JOIN agents_instance i ON i.template_id=t.id
   WHERE t.id=? AND t.current_version=? AND t.origin='custom' AND t.owner_user_id=? AND t.creator_user_id=?
   AND i.bot_id=? AND i.template_version=? AND i.name=? AND i.engine=? AND i.owner_user_id=? AND i.creator_user_id=?
   AND i.gone=0 AND i.legacy=1 AND NOT EXISTS (SELECT 1 FROM agents_template_access WHERE template_id=t.id)
   AND NOT EXISTS (SELECT 1 FROM agents_instance WHERE template_id=t.id AND bot_id<>i.bot_id)
   AND NOT EXISTS (SELECT 1 FROM agents_instance_exec WHERE instance_id=i.bot_id)
   AND EXISTS (SELECT 1 FROM agents_meta WHERE key=? AND value=?)`)
    .get(
      tid,
      pin.currentVersion,
      owner.userId,
      owner.userId,
      bot.id,
      pin.instanceVersion,
      bot.name,
      bot.agent,
      owner.userId,
      owner.userId,
      `owner-template-engine:${tid}`,
      bot.agent
    )
  if (!template || (template.name !== pin.previousName && template.name !== bot.name)) {
    changed()
  }
  for (const version of new Set([1, pin.currentVersion, pin.instanceVersion])) {
    const row = db
      .prepare(
        'SELECT instructions_key,context_key FROM agents_template_version WHERE template_id=? AND version=?'
      )
      .get(tid, version)
    const instructions = templateContentKey(tid, version, 'instructions.md')
    const context = templateContentKey(tid, version, 'context.md')
    if (
      !row ||
      row.instructions_key !== instructions ||
      row.context_key !== context ||
      !repo.store.has(instructions) ||
      !repo.store.has(context)
    ) {
      changed()
    }
  }
  if (template.name === bot.name) {
    return { change: 'already-named' }
  }
  return {
    change: 'renamed',
    apply: () => {
      const result = db
        .prepare('UPDATE agents_template SET name=?,updated_at=? WHERE id=? AND name=?')
        .run(bot.name, repo.ports.now(), tid, pin.previousName)
      if (result.changes !== 1) {
        changed()
      }
    }
  }
}

export function maintainOwnerRegistry(
  repo: AgentsRepository,
  users: AgentsUsers,
  owner: AgentActor,
  request: MaintenanceRequest,
  content: AgentTemplateContent
): MaintenanceResult {
  return repo.transaction(() => {
    users.requireCurrent(owner)
    users.requireOwner(owner)
    const { action, manifest, review } = request
    if (
      repo.creating ||
      manifest.targets.length !== 1 ||
      (action !== 'register-instance' && action !== 'sync-name')
    ) {
      changed()
    }
    const reviewed = reviewOwnerTemplates(repo, owner, manifest.targets, action, content, {
      dryRun: true
    })
    const [bot] = reviewed.bots
    const op =
      action === 'register-instance'
        ? register(repo, owner, bot, manifest)
        : syncName(repo, owner, bot, manifest)
    const reviewId = createHash('sha256')
      .update(
        JSON.stringify([
          'owner-registry-v1',
          reviewed.reviewId,
          manifest,
          bot.folderWorkspaceId,
          bot.chatSessionId
        ])
      )
      .digest('hex')
    if (!review.dryRun) {
      if (review.confirm !== reviewId) {
        changed()
      }
      op.apply?.()
    }
    return {
      action,
      dryRun: review.dryRun,
      ...(review.dryRun ? { reviewId } : {}),
      rows: [{ instanceId: bot.id, expectedName: bot.name, engine: bot.agent, change: op.change }]
    }
  })
}
