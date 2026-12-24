import type {
  AgentAccessEntry,
  AgentPage,
  AgentTemplateContent,
  AgentTemplateDetail,
  AgentTemplateSummary,
  AgentTemplateVersion
} from '../../shared/agents/agents-contract'
import { AgentsError } from './agents-error'
import { ownerTemplateEngine } from './agents-owner-templates'
import { templateContentKey } from './agents-object-store'
import type { AgentActor } from './agents-ports'
import {
  str,
  num,
  limitOf,
  offsetOf,
  cursorOf,
  like,
  capabilityIds,
  memoryPolicy,
  templateAccessLevel
} from './agents-values'
import type { Row } from './agents-values'
import type { AgentsRepository } from './agents-repository'
import type { AgentsUsers } from './agents-users'
import type { AgentsAccess } from './agents-access'

export class AgentsTemplates {
  constructor(
    private readonly repo: AgentsRepository,
    private readonly users: AgentsUsers,
    private readonly access: AgentsAccess
  ) {}

  /** Built-in templates from Orca's catalog become template rows, version 1, once; usable by the whole org. */
  ensureBuiltinTemplates(): void {
    const owner = this.users.ownerActor()
    if (!owner) {
      return
    }
    const now = this.repo.ports.now()
    for (const builtin of this.repo.ports.builtinTemplates()) {
      const has = this.repo.db.prepare('SELECT 1 FROM agents_template WHERE id = ?').get(builtin.id)
      if (has) {
        continue
      }
      this.repo.transaction(() => {
        this.writeVersion(builtin.id, 1, owner.userId, builtin.content, undefined)
        this.repo.db
          .prepare(
            `INSERT OR IGNORE INTO agents_template (id, name, origin, creator_user_id, owner_user_id, current_version, created_at, updated_at)
             VALUES (?, ?, 'builtin', ?, ?, 1, ?, ?)`
          )
          .run(builtin.id, builtin.name, owner.userId, owner.userId, now, now)
        this.repo.db
          .prepare(
            `INSERT OR IGNORE INTO agents_template_access (template_id, subject, level) VALUES (?, 'org', 'use')`
          )
          .run(builtin.id)
      })
    }
  }

  writeVersion(
    templateId: string,
    version: number,
    byUserId: string,
    content: AgentTemplateContent,
    note: string | undefined
  ): AgentTemplateVersion {
    const instructionsKey = templateContentKey(templateId, version, 'instructions.md')
    const contextKey = templateContentKey(templateId, version, 'context.md')
    this.repo.store.put(instructionsKey, content.instructions)
    this.repo.store.put(contextKey, content.context)
    const now = this.repo.ports.now()
    this.repo.db
      .prepare(
        `INSERT INTO agents_template_version (template_id, version, created_by_user_id, created_at, instructions_key, context_key, skills_json, memory, tools_json, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        templateId,
        version,
        byUserId,
        now,
        instructionsKey,
        contextKey,
        JSON.stringify(content.skills),
        content.memory,
        JSON.stringify(content.tools),
        note ?? null
      )
    return {
      version,
      createdByUserId: byUserId,
      createdAt: now,
      contentKeys: { instructions: instructionsKey, context: contextKey },
      ...(note ? { note } : {})
    }
  }

  assertContent(content: AgentTemplateContent): void {
    if (
      !content ||
      typeof content.instructions !== 'string' ||
      typeof content.context !== 'string' ||
      !Array.isArray(content.skills) ||
      !Array.isArray(content.tools) ||
      !['none', 'own', 'shared-floor'].includes(content.memory) ||
      content.instructions.length > 200_000 ||
      content.context.length > 200_000
    ) {
      throw new AgentsError('invalid_argument', 'Template content is malformed.')
    }
  }

  private visibleInstanceCountOfTemplate(actor: AgentActor, templateId: string): number {
    const v = this.access.instanceVisibleSql(actor)
    return num(
      this.repo.db
        .prepare(`SELECT COUNT(*) AS n FROM agents_instance i WHERE i.template_id = ? AND ${v.sql}`)
        .get(templateId, ...v.args)?.n
    )
  }

  private templateSummary(actor: AgentActor, row: Row): AgentTemplateSummary {
    return {
      id: str(row.id),
      name: str(row.name),
      currentVersion: num(row.current_version),
      creatorUserId: str(row.creator_user_id),
      ownerUserId: str(row.owner_user_id),
      creatorName: this.users.userName(str(row.creator_user_id)),
      ownerName: this.users.userName(str(row.owner_user_id)),
      origin: row.origin === 'builtin' ? 'builtin' : 'custom',
      instanceCount: this.visibleInstanceCountOfTemplate(actor, str(row.id)),
      createdAt: num(row.created_at),
      updatedAt: num(row.updated_at)
    }
  }

  listTemplates(
    actor: AgentActor,
    input: { query?: string; limit?: number; cursor?: string; readOnly?: boolean }
  ): AgentPage<AgentTemplateSummary> {
    if (!input.readOnly) {
      this.ensureBuiltinTemplates()
    }
    const v = this.access.templateVisibleSql(actor)
    const where = [v.sql]
    const args: (string | number)[] = [...v.args]
    if (input.query?.trim()) {
      where.push(`t.name LIKE ? ESCAPE '\\'`)
      args.push(like(input.query.trim()))
    }
    const total = num(
      this.repo.db
        .prepare(`SELECT COUNT(*) AS n FROM agents_template t WHERE ${where.join(' AND ')}`)
        .get(...args)?.n
    )
    const limit = limitOf(input.limit)
    const offset = offsetOf(input.cursor)
    const rows = this.repo.db
      .prepare(
        `SELECT t.* FROM agents_template t WHERE ${where.join(' AND ')} ORDER BY t.name COLLATE NOCASE, t.id LIMIT ? OFFSET ?`
      )
      .all(...args, limit, offset)
    return {
      items: rows.map((r) => this.templateSummary(actor, r)),
      total,
      ...(offset + rows.length < total ? { nextCursor: cursorOf(offset + rows.length) } : {})
    }
  }

  getTemplate(actor: AgentActor, templateId: string, version?: number): AgentTemplateDetail {
    this.users.requireCurrent(actor)
    this.ensureBuiltinTemplates()
    const row = this.repo.db.prepare('SELECT * FROM agents_template WHERE id = ?').get(templateId)
    const level = row ? this.access.templateLevel(actor, row) : null
    if (!row || !level) {
      throw new AgentsError('not_found', 'Template not found.')
    }
    const versions = this.repo.db
      .prepare('SELECT * FROM agents_template_version WHERE template_id = ? ORDER BY version')
      .all(templateId)
    const wanted = version ?? num(row.current_version)
    const chosen = versions.find((v) => num(v.version) === wanted)
    if (!chosen) {
      throw new AgentsError('not_found', 'Template version not found.')
    }
    const content: AgentTemplateContent & { version: number } = {
      version: wanted,
      instructions: this.repo.store.getText(str(chosen.instructions_key)) ?? '',
      context: this.repo.store.getText(str(chosen.context_key)) ?? '',
      skills: capabilityIds(chosen.skills_json),
      memory: memoryPolicy(chosen.memory),
      tools: capabilityIds(chosen.tools_json)
    }
    const access: AgentAccessEntry[] =
      level === 'owner' || level === 'edit'
        ? this.repo.db
            .prepare(
              'SELECT subject, level FROM agents_template_access WHERE template_id = ? ORDER BY subject'
            )
            .all(templateId)
            .map((a) => ({ subject: str(a.subject), level: templateAccessLevel(a.level) }))
        : []
    return {
      ...this.templateSummary(actor, row),
      defaultEngine: ownerTemplateEngine(this.repo, templateId),
      versions: versions.map((v) => ({
        version: num(v.version),
        createdByUserId: str(v.created_by_user_id),
        createdAt: num(v.created_at),
        contentKeys: { instructions: str(v.instructions_key), context: str(v.context_key) },
        ...(v.note ? { note: str(v.note) } : {})
      })),
      content,
      access,
      myLevel: level
    }
  }
}
