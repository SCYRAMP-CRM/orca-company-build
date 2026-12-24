import { AgentsError } from './agents-error'
import type { AgentActor } from './agents-ports'
import { str, num, nullableStr, isAgentRecord } from './agents-values'
import type { Row } from './agents-values'
import type { AgentsRepository } from './agents-repository'
import type { AgentsUsers } from './agents-users'
import type { AgentsTemplates } from './agents-templates'

export class AgentsLegacy {
  constructor(
    private readonly repo: AgentsRepository,
    private readonly users: AgentsUsers,
    private readonly templates: AgentsTemplates
  ) {}

  /** Maps bots made before Agents (or by the CLI) to instances. Idempotent: INSERT OR IGNORE by bot id. */
  mapLegacy(actor: AgentActor): {
    instancesMapped: number
    issuesMapped: number
    alreadyMapped: number
  } {
    this.users.requireOwner(actor)
    return this.mapLegacyUnchecked(actor)
  }

  private mapLegacyUnchecked(
    owner: AgentActor,
    listItems = true
  ): {
    instancesMapped: number
    issuesMapped: number
    alreadyMapped: number
  } {
    this.templates.ensureBuiltinTemplates()
    let instancesMapped = 0
    let alreadyMapped = 0
    let issuesMapped = 0
    const now = this.repo.ports.now()
    this.repo.transaction(() => {
      for (const bot of this.repo.ports.bots.list()) {
        const known = this.repo.db
          .prepare('SELECT 1 FROM agents_instance WHERE bot_id = ?')
          .get(bot.id)
        if (known) {
          alreadyMapped += 1
          continue
        }
        const template = bot.templateId
          ? this.repo.db
              .prepare('SELECT id, current_version FROM agents_template WHERE id = ?')
              .get(bot.templateId)
          : undefined
        this.repo.db
          .prepare(
            `INSERT OR IGNORE INTO agents_instance (bot_id, name, engine, template_id, template_version, creator_user_id, owner_user_id, legacy, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
          )
          .run(
            bot.id,
            bot.name,
            bot.agent,
            template ? str(template.id) : null,
            template ? 1 : null,
            owner.userId,
            owner.userId,
            bot.createdAt || now
          )
        instancesMapped += 1
        if (bot.projectId) {
          // The legacy single assignment becomes one link; its chat is made when it is first opened.
          this.repo.db
            .prepare(
              `INSERT OR IGNORE INTO agents_floor_link (instance_id, floor_id, floor_name, state, linked_at) VALUES (?, ?, NULL, 'linked', ?)`
            )
            .run(bot.id, bot.projectId, now)
        }
      }
      const unmapped = listItems
        ? this.repo.db
            .prepare(
              `SELECT it.uid, it.owner_bot_id, it.chat_id, it.made_by, it.created_at FROM items it
               WHERE NOT EXISTS (SELECT 1 FROM agents_issue a WHERE a.item_uid = it.uid)
               AND NOT EXISTS (SELECT 1 FROM agents_private_origin h WHERE h.item_uid=it.uid)`
            )
            .all()
        : []
      this.indexLegacyIssues(unmapped, owner.userId)
      issuesMapped = unmapped.length
    })
    return { instancesMapped, issuesMapped, alreadyMapped }
  }

  indexLegacyIssues(unmapped: Row[], fallbackOwner?: string): void {
    for (const item of unmapped) {
      const ownerBot = str(item.owner_bot_id)
      const instance = this.repo.db
        .prepare('SELECT * FROM agents_instance WHERE bot_id = ?')
        .get(ownerBot)
      const creator = instance ? str(instance.owner_user_id) : fallbackOwner
      if (!creator) {
        throw new AgentsError('unavailable', 'The goal owner could not be verified.')
      }
      let madeBy: { botId?: string; chatId?: string } = {}
      try {
        const origin: unknown = item.made_by ? JSON.parse(str(item.made_by)) : null
        if (isAgentRecord(origin)) {
          if (typeof origin.botId === 'string') {
            madeBy.botId = origin.botId
          }
          if (typeof origin.chatId === 'string') {
            madeBy.chatId = origin.chatId
          }
        }
      } catch {
        madeBy = {}
      }
      const originBot = madeBy.botId ?? ownerBot
      const originInstance = this.repo.db
        .prepare('SELECT * FROM agents_instance WHERE bot_id = ?')
        .get(originBot)
      this.repo.db
        .prepare(
          `INSERT OR IGNORE INTO agents_issue (item_uid, creator_user_id, origin_chat_id, origin_instance_id, origin_template_id, origin_template_version, floor_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
        )
        .run(
          str(item.uid),
          creator,
          madeBy.chatId ?? nullableStr(item.chat_id),
          originInstance ? originBot : null,
          originInstance ? nullableStr(originInstance.template_id) : null,
          originInstance && originInstance.template_version != null
            ? num(originInstance.template_version)
            : null,
          num(item.created_at) || this.repo.ports.now()
        )
    }
  }

  /**
   * Cheap, lazy catch-up so bots made through the CLI show up without an explicit map call. It never
   * lists items: a task stays out of Issues until someone asks for it, so opening a screen cannot.
   */
  catchUp(): void {
    const owner = this.users.ownerActor()
    if (!owner || this.repo.creating > 0) {
      return
    }
    const bots = this.repo.ports.bots.list()
    const rows = this.repo.db.prepare('SELECT bot_id, gone FROM agents_instance').all()
    // A deleted bot's instance disappears from every list; a bot list that reads empty is never proof of deletion.
    if (bots.length > 0) {
      const live = new Set(bots.map((bot) => bot.id))
      for (const row of rows) {
        const gone = live.has(str(row.bot_id)) ? 0 : 1
        if (num(row.gone) !== gone) {
          this.repo.db
            .prepare('UPDATE agents_instance SET gone = ? WHERE bot_id = ?')
            .run(gone, str(row.bot_id))
        }
      }
    }
    // By id, not by count: a deleted bot keeps its row and must not hide a new one.
    const registered = new Set(rows.map((row) => str(row.bot_id)))
    if (bots.some((bot) => !registered.has(bot.id))) {
      this.mapLegacyUnchecked(owner, false)
    }
  }
}
