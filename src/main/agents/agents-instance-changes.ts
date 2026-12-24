import type { AgentInstanceSummary } from '../../shared/agents/agents-contract'
import { AgentsError } from './agents-error'
import { ownerTemplateEngine } from './agents-owner-templates'
import { instanceContentKey } from './agents-object-store'
import type { AgentActor } from './agents-ports'
import { str, num, capabilityIds, memoryPolicy } from './agents-values'
import type { AgentsRepository } from './agents-repository'
import type { AgentsAccess } from './agents-access'
import type { AgentsInstances } from './agents-instances'

export class AgentsInstanceChanges {
  constructor(
    private readonly repo: AgentsRepository,
    private readonly access: AgentsAccess,
    private readonly instances: AgentsInstances
  ) {}

  async createInstance(
    actor: AgentActor,
    input: {
      templateId: string
      templateVersion?: number
      name?: string
      engine?: string
      requestKey: string
    }
  ): Promise<AgentInstanceSummary> {
    return this.repo.idempotent(
      actor,
      'instances.create',
      input.requestKey,
      { t: input.templateId, v: input.templateVersion, n: input.name, e: input.engine },
      async (state) => {
        const template = this.repo.db
          .prepare('SELECT * FROM agents_template WHERE id = ?')
          .get(input.templateId)
        const level = template ? this.access.templateLevel(actor, template) : null
        if (!template || !level) {
          throw new AgentsError('not_found', 'Template not found.')
        }
        if (level === 'view') {
          throw new AgentsError(
            'forbidden',
            'You can view this template but not make agents from it.'
          )
        }
        const pending = state.pendingInstance
          ? this.access.instanceRow(actor, state.pendingInstance)
          : null
        const version =
          input.templateVersion ??
          num(pending ? pending.template_version : template.current_version)
        if (
          !this.repo.db
            .prepare('SELECT 1 FROM agents_template_version WHERE template_id = ? AND version = ?')
            .get(input.templateId, version)
        ) {
          throw new AgentsError('not_found', 'Template version not found.')
        }
        let id = state.pendingInstance
        if (id) {
          if (
            !pending ||
            pending.owner_user_id !== actor.userId ||
            pending.creator_user_id !== actor.userId ||
            pending.template_id !== input.templateId ||
            num(pending.template_version) !== version ||
            num(pending.legacy) !== 0 ||
            !this.repo.ports.bots.get(id)
          ) {
            throw new AgentsError('unavailable', 'The unfinished instance changed.')
          }
        } else {
          const name = (input.name?.trim() || `${str(template.name)} agent`).slice(0, 80)
          const agent = input.engine || ownerTemplateEngine(this.repo, input.templateId) || 'claude'
          // Reserve before dispatching outside SQLite. A crash with no returned ID must fail closed.
          state.reserveInstance()
          this.repo.creating += 1
          try {
            const bot = await this.repo.ports.bots.create({
              name,
              agent,
              templateId: input.templateId
            })
            this.repo.transaction(() => {
              this.repo.db
                .prepare(
                  `INSERT INTO agents_instance (bot_id, name, engine, template_id, template_version, creator_user_id, owner_user_id, legacy, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
                )
                .run(
                  bot.id,
                  bot.name,
                  bot.agent,
                  input.templateId,
                  version,
                  actor.userId,
                  actor.userId,
                  this.repo.ports.now()
                )
              state.checkpointInstance(bot.id)
            })
            id = bot.id
          } finally {
            this.repo.creating -= 1
          }
        }
        this.writeInstanceContent(actor.userId, id, input.templateId, version)
        await this.repo.exec.apply(id)
        return id
      },
      (id) => this.instances.getInstance(actor, id)
    )
  }

  /**
   * The instance's own content in the object store, scoped by its owner and id (`users/<user>/instances/<id>/...`): a copy of the
   * template version it was made from, so it keeps working if the template moves on, plus a manifest naming the permitted tools and
   * skills. Metadata only in the database; the files are authoritative. Retried writes are no-ops.
   */
  private writeInstanceContent(
    ownerUserId: string,
    instanceId: string,
    templateId: string,
    version: number
  ): void {
    const row = this.repo.db
      .prepare('SELECT * FROM agents_template_version WHERE template_id = ? AND version = ?')
      .get(templateId, version)
    if (!row) {
      return
    }
    this.repo.store.put(
      instanceContentKey(ownerUserId, instanceId, 'instructions.md'),
      this.repo.store.getText(str(row.instructions_key)) ?? ''
    )
    this.repo.store.put(
      instanceContentKey(ownerUserId, instanceId, 'context.md'),
      this.repo.store.getText(str(row.context_key)) ?? ''
    )
    this.repo.store.put(
      instanceContentKey(ownerUserId, instanceId, 'manifest.json'),
      JSON.stringify(
        {
          instanceId,
          ownerUserId: ownerUserId,
          templateId,
          templateVersion: version,
          skills: capabilityIds(row.skills_json),
          tools: capabilityIds(row.tools_json),
          memory: memoryPolicy(row.memory)
        },
        null,
        2
      )
    )
  }

  async renameInstance(
    actor: AgentActor,
    input: { instanceId: string; name: string; requestKey: string }
  ): Promise<AgentInstanceSummary> {
    const name = input.name?.trim()
    if (!name || name.length > 80) {
      throw new AgentsError('invalid_argument', 'A name of up to 80 characters is required.')
    }
    return this.repo.idempotent(
      actor,
      'instances.rename',
      input.requestKey,
      input,
      async () => {
        const row = this.access.instanceRow(actor, input.instanceId)
        if (!this.access.canWriteInstance(actor, row)) {
          throw new AgentsError('forbidden', 'You cannot change this agent.')
        }
        const bot = await this.repo.ports.bots.rename(input.instanceId, name)
        this.repo.db
          .prepare('UPDATE agents_instance SET name = ? WHERE bot_id = ?')
          .run(bot.name, input.instanceId)
        return input.instanceId
      },
      (id) => this.instances.getInstance(actor, id)
    )
  }

  async upgradeInstance(
    actor: AgentActor,
    input: { instanceId: string; templateVersion?: number; requestKey: string }
  ) {
    return this.repo.idempotent(
      actor,
      'instances.upgrade',
      input.requestKey,
      { i: input.instanceId, v: input.templateVersion },
      async () => {
        const row = this.access.instanceRow(actor, input.instanceId)
        if (!this.access.canWriteInstance(actor, row) || row.template_id == null) {
          throw new AgentsError('forbidden', 'You cannot change this agent.')
        }
        const template = this.repo.db
          .prepare('SELECT * FROM agents_template WHERE id = ?')
          .get(str(row.template_id))
        if (
          !template ||
          !this.access.templateLevel(actor, template) ||
          this.access.templateLevel(actor, template) === 'view'
        ) {
          throw new AgentsError('not_found', 'Template not found.')
        }
        const version = input.templateVersion ?? num(template.current_version)
        if (
          !this.repo.db
            .prepare('SELECT 1 FROM agents_template_version WHERE template_id = ? AND version = ?')
            .get(str(row.template_id), version)
        ) {
          throw new AgentsError('not_found', 'Template version not found.')
        }
        this.repo.db
          .prepare('UPDATE agents_instance SET template_version = ? WHERE bot_id = ?')
          .run(version, input.instanceId)
        // A legacy link records provenance only. Never replace its personal files.
        if (row.legacy === 1 && ownerTemplateEngine(this.repo, str(row.template_id))) {
          return input.instanceId
        }
        this.writeInstanceContent(
          str(row.owner_user_id),
          input.instanceId,
          str(row.template_id),
          version
        )
        await this.repo.exec.apply(input.instanceId, true)
        return input.instanceId
      },
      (id) => {
        this.access.instanceRow(actor, id)
        return this.repo.exec.view(id)
      }
    )
  }
}
