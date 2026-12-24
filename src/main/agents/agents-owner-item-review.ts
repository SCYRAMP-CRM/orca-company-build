import type { AgentTemplateContent } from '../../shared/agents/agents-contract'
import type { AgentsUsers } from './agents-users'
import { reviewOwnerTemplates } from './agents-owner-template-review'
import { createHash } from 'node:crypto'
import type {
  MaintenanceRequest,
  MaintenanceResult
} from '../../shared/agents/owner-template-maintenance'
import type { AgentActor, AgentBotLite } from './agents-ports'
import type { AgentsRepository } from './agents-repository'
import type { AgentsLegacy } from './agents-legacy'
import { AgentsError } from './agents-error'
import { isAgentRecord, str } from './agents-values'

function drift(): never {
  throw new AgentsError('template_changed', 'Review the selected legacy items again.')
}

// The caller holds the same immediate transaction and owner checks as setup. Do not call
// catchUp/mapLegacy: both can register other bots and import work outside this manifest.
function indexReviewedItems(
  repo: AgentsRepository,
  legacy: AgentsLegacy,
  owner: AgentActor,
  bot: AgentBotLite,
  targetReview: string,
  uids: string[],
  review: MaintenanceRequest['review']
): MaintenanceResult {
  const db = repo.db
  const instance = db
    .prepare(`SELECT created_at FROM agents_instance
   WHERE bot_id=? AND name=? AND engine=? AND owner_user_id=? AND creator_user_id=?
   AND legacy=1 AND gone=0 AND template_id IS NULL AND template_version IS NULL`)
    .get(bot.id, bot.name, bot.agent, owner.userId, owner.userId)
  if (
    !instance ||
    bot.templateId ||
    db.prepare('SELECT 1 FROM agents_instance_exec WHERE instance_id=?').get(bot.id)
  ) {
    drift()
  }
  // Use immutable UIDs, never titles or list positions. Include revisions and the last event
  // so a comment, reassignment or status transition requires a new review.
  const items = uids.map((uid) => {
    const row = db
      .prepare(`SELECT uid,owner_bot_id,chat_id,made_by,created_at,version,updated_at,last_event_id,status
      FROM items WHERE uid=? AND owner_bot_id=?`)
      .get(uid, bot.id)
    if (
      !row ||
      !row.created_at ||
      db.prepare('SELECT 1 FROM agents_private_origin WHERE item_uid=?').get(uid)
    ) {
      drift()
    }
    let chat = row.chat_id
    if (row.made_by) {
      let source: unknown
      try {
        source = JSON.parse(str(row.made_by))
      } catch {
        drift()
      }
      if (!isAgentRecord(source) || (source.botId != null && source.botId !== bot.id)) {
        drift()
      }
      if (typeof source.chatId === 'string') {
        chat = source.chatId
      }
    }
    return { row, chat }
  })
  const reviewId = createHash('sha256')
    .update(JSON.stringify(['legacy-index-v1', targetReview, instance.created_at, items]))
    .digest('hex')
  if (!review.dryRun && review.confirm !== reviewId) {
    drift()
  }
  const missing = () => {
    return items.filter(({ row, chat }) => {
      const mapped = db.prepare('SELECT * FROM agents_issue WHERE item_uid=?').get(str(row.uid))
      if (!mapped) {
        return true
      }
      if (
        mapped.creator_user_id !== owner.userId ||
        mapped.origin_instance_id !== bot.id ||
        mapped.origin_chat_id !== chat ||
        mapped.origin_template_id !== null ||
        mapped.origin_template_version !== null ||
        mapped.created_at !== row.created_at ||
        mapped.floor_id !== null
      ) {
        drift()
      }
      return false
    })
  }
  const todo = missing()
  if (!review.dryRun && todo.length) {
    legacy.indexLegacyIssues(todo.map(({ row }) => row))
    if (missing().length) {
      drift()
    }
  }
  return {
    action: 'reconcile-items',
    dryRun: review.dryRun,
    ...(review.dryRun ? { reviewId } : {}),
    rows: [
      {
        instanceId: bot.id,
        expectedName: bot.name,
        engine: bot.agent,
        itemCount: items.length,
        change: todo.length ? 'indexed' : 'already-indexed'
      }
    ]
  }
}

export function reconcileOwnerItems(
  repo: AgentsRepository,
  users: AgentsUsers,
  legacy: AgentsLegacy,
  owner: AgentActor,
  { manifest, review, action }: MaintenanceRequest,
  content: AgentTemplateContent
): MaintenanceResult {
  return repo.transaction(() => {
    users.requireCurrent(owner)
    users.requireOwner(owner)
    if (
      action !== 'reconcile-items' ||
      repo.creating ||
      !manifest.itemUids ||
      manifest.targets.length !== 1
    ) {
      drift()
    }
    const reviewed = reviewOwnerTemplates(repo, owner, manifest.targets, action, content, {
      dryRun: true
    })
    return indexReviewedItems(
      repo,
      legacy,
      owner,
      reviewed.bots[0],
      reviewed.reviewId,
      manifest.itemUids,
      review
    )
  })
}
