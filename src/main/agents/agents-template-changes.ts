import type {
  AgentAccessEntry,
  AgentTemplateContent,
  AgentTemplateDetail
} from '../../shared/agents/agents-contract'
import { AgentsError } from './agents-error'
import type { AgentActor } from './agents-ports'
import { num, deterministicId } from './agents-values'
import type { AgentsRepository } from './agents-repository'
import type { AgentsAccess } from './agents-access'
import type { AgentsTemplates } from './agents-templates'

export class AgentsTemplateChanges {
  constructor(
    private readonly repo: AgentsRepository,
    private readonly access: AgentsAccess,
    private readonly templates: AgentsTemplates
  ) {}

  async createTemplate(
    actor: AgentActor,
    input: { name: string; content: AgentTemplateContent; requestKey: string }
  ): Promise<AgentTemplateDetail> {
    const name = input.name?.trim()
    if (!name || name.length > 120) {
      throw new AgentsError('invalid_argument', 'A template needs a name of up to 120 characters.')
    }
    this.templates.assertContent(input.content)
    return this.repo.idempotent(
      actor,
      'templates.create',
      input.requestKey,
      { name, content: input.content },
      async () => {
        const id = deterministicId('tpl', actor, 'templates.create', input.requestKey)
        const now = this.repo.ports.now()
        this.repo.transaction(() => {
          if (this.repo.db.prepare('SELECT 1 FROM agents_template WHERE id = ?').get(id)) {
            return
          }
          this.templates.writeVersion(id, 1, actor.userId, input.content, undefined)
          this.repo.db
            .prepare(
              `INSERT INTO agents_template (id, name, origin, creator_user_id, owner_user_id, current_version, created_at, updated_at)
               VALUES (?, ?, 'custom', ?, ?, 1, ?, ?)`
            )
            .run(id, name, actor.userId, actor.userId, now, now)
        })
        return id
      },
      (id) => this.templates.getTemplate(actor, id)
    )
  }

  async addTemplateVersion(
    actor: AgentActor,
    input: {
      templateId: string
      baseVersion: number
      content: AgentTemplateContent
      note?: string
      requestKey: string
    }
  ): Promise<AgentTemplateDetail> {
    this.templates.assertContent(input.content)
    return this.repo.idempotent(
      actor,
      'templates.addVersion',
      input.requestKey,
      input,
      async () => {
        this.repo.transaction(() => {
          const row = this.repo.db
            .prepare('SELECT * FROM agents_template WHERE id = ?')
            .get(input.templateId)
          const level = row ? this.access.templateLevel(actor, row) : null
          if (!row || !level) {
            throw new AgentsError('not_found', 'Template not found.')
          }
          if (level !== 'owner' && level !== 'edit') {
            throw new AgentsError('forbidden', 'You cannot edit this template.')
          }
          if (num(row.current_version) !== input.baseVersion) {
            throw new AgentsError(
              'template_changed',
              'Someone else changed this template. Reload and try again.'
            )
          }
          const next = input.baseVersion + 1
          this.templates.writeVersion(
            input.templateId,
            next,
            actor.userId,
            input.content,
            input.note
          )
          this.repo.db
            .prepare('UPDATE agents_template SET current_version = ?, updated_at = ? WHERE id = ?')
            .run(next, this.repo.ports.now(), input.templateId)
        })
        return input.templateId
      },
      (id) => this.templates.getTemplate(actor, id)
    )
  }

  async setTemplateAccess(
    actor: AgentActor,
    input: { templateId: string; access: AgentAccessEntry[]; requestKey: string }
  ): Promise<AgentTemplateDetail> {
    return this.repo.idempotent(
      actor,
      'templates.setAccess',
      input.requestKey,
      input,
      async () => {
        this.repo.transaction(() => {
          const row = this.repo.db
            .prepare('SELECT * FROM agents_template WHERE id = ?')
            .get(input.templateId)
          const level = row ? this.access.templateLevel(actor, row) : null
          if (!row || !level) {
            throw new AgentsError('not_found', 'Template not found.')
          }
          if (level !== 'owner') {
            throw new AgentsError('forbidden', 'Only the template owner can change access.')
          }
          this.repo.db
            .prepare('DELETE FROM agents_template_access WHERE template_id = ?')
            .run(input.templateId)
          for (const entry of input.access) {
            if (
              !(entry.subject === 'org' || /^user:[^\s]{1,100}$/.test(entry.subject)) ||
              !['view', 'use', 'edit'].includes(entry.level)
            ) {
              throw new AgentsError('invalid_argument', 'Bad access entry.')
            }
            this.repo.db
              .prepare(
                'INSERT OR REPLACE INTO agents_template_access (template_id, subject, level) VALUES (?, ?, ?)'
              )
              .run(input.templateId, entry.subject, entry.level)
          }
        })
        return input.templateId
      },
      (id) => this.templates.getTemplate(actor, id)
    )
  }
}
