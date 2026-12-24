// An instance must have an applied policy before its chat can start.
import type SyncDatabase from '../sqlite/sync-database'
import type { AgentExecutionView } from '../../shared/agents/agents-execution-contract'
import type { AgentTemplateContent } from '../../shared/agents/agents-contract'
import { AgentsError } from './agents-error'
import { AgentsCapabilities } from './agents-capabilities'
import type { AgentsObjectStore } from './agents-object-store'
import type { AgentBotLite, AgentsPorts } from './agents-ports'
import { computePolicy, viewOfPolicy } from './agents-policy'
import { str, num, capabilityIds, memoryPolicy } from './agents-values'

export { skillObjectKey, toolObjectKey } from './agents-capabilities'

const PENDING: AgentExecutionView = {
  state: 'pending',
  templateId: null,
  templateVersion: null,
  appliedAt: null,
  instructions: false,
  context: false,
  skills: [],
  tools: [],
  memory: 'none',
  denied: [],
  limitations: ['Nothing from the template is in force yet.']
}

export class AgentsExecution {
  readonly capabilities: AgentsCapabilities

  constructor(
    private readonly db: SyncDatabase,
    private readonly store: AgentsObjectStore,
    private readonly ports: AgentsPorts
  ) {
    this.capabilities = new AgentsCapabilities(db, store, ports)
  }

  private versionContent(
    templateId: string,
    version: number
  ): { name: string; content: AgentTemplateContent } {
    const template = this.db
      .prepare('SELECT name FROM agents_template WHERE id = ?')
      .get(templateId)
    const row = this.db
      .prepare('SELECT * FROM agents_template_version WHERE template_id = ? AND version = ?')
      .get(templateId, version)
    if (!template || !row) {
      throw new AgentsError('not_found', 'Template version not found.')
    }
    return {
      name: str(template.name),
      content: {
        instructions: this.store.getText(str(row.instructions_key)) ?? '',
        context: this.store.getText(str(row.context_key)) ?? '',
        skills: capabilityIds(row.skills_json),
        memory: memoryPolicy(row.memory),
        tools: capabilityIds(row.tools_json)
      }
    }
  }

  view(instanceId: string): AgentExecutionView {
    const row = this.db
      .prepare('SELECT * FROM agents_instance_exec WHERE instance_id = ?')
      .get(instanceId)
    if (!row) {
      return PENDING
    }
    const view: AgentExecutionView = JSON.parse(str(row.view_json))
    return { ...view, state: row.state === 'applied' ? 'applied' : 'failed' }
  }

  /** Computes the instance's policy now and puts it in force when it differs from what is recorded (or the last apply failed). */
  async apply(instanceId: string, force = false): Promise<AgentExecutionView> {
    const instance = this.db
      .prepare('SELECT * FROM agents_instance WHERE bot_id = ?')
      .get(instanceId)
    const bot: AgentBotLite | null = this.ports.bots.get(instanceId)
    if (
      !instance ||
      !bot ||
      num(instance.legacy) === 1 ||
      instance.template_id == null ||
      instance.template_version == null
    ) {
      return PENDING
    }
    const { name, content } = this.versionContent(
      str(instance.template_id),
      num(instance.template_version)
    )
    const policy = computePolicy({
      templateId: str(instance.template_id),
      templateName: name,
      templateVersion: num(instance.template_version),
      content,
      skills: this.capabilities.skillCatalog(),
      tools: this.capabilities.toolCatalog(),
      authorized: this.capabilities.authorizedFor(str(instance.owner_user_id))
    })
    const recorded = this.db
      .prepare('SELECT policy_hash, state FROM agents_instance_exec WHERE instance_id = ?')
      .get(instanceId)
    if (
      !force &&
      recorded &&
      recorded.policy_hash === policy.hash &&
      recorded.state === 'applied'
    ) {
      return this.view(instanceId)
    }
    let state: 'applied' | 'failed' = 'applied'
    try {
      await this.ports.execution.apply({ bot, policy })
    } catch {
      state = 'failed'
    }
    const view = viewOfPolicy(policy, state, this.ports.now())
    if (state === 'failed') {
      view.limitations = [
        'The template could not be applied to this agent, so it is not trusted to be in force.',
        ...view.limitations
      ]
    }
    this.db
      .prepare(
        `INSERT INTO agents_instance_exec (instance_id, template_id, template_version, policy_hash, state, view_json, applied_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(instance_id) DO UPDATE SET template_id = excluded.template_id, template_version = excluded.template_version,
           policy_hash = excluded.policy_hash, state = excluded.state, view_json = excluded.view_json, applied_at = excluded.applied_at`
      )
      .run(
        instanceId,
        policy.templateId,
        policy.templateVersion,
        policy.hash,
        state,
        JSON.stringify(view),
        view.appliedAt
      )
    return view
  }

  /** Fails closed: an instance whose template is not in force does not get a chat started. */
  async ensureInForce(instanceId: string): Promise<void> {
    const instance = this.db
      .prepare('SELECT template_id, legacy FROM agents_instance WHERE bot_id = ?')
      .get(instanceId)
    if (!instance || instance.template_id == null || num(instance.legacy) === 1) {
      return
    }
    const view = await this.apply(instanceId)
    if (view.state !== 'applied') {
      throw new AgentsError(
        'unavailable',
        'This agent\u2019s template could not be applied, so it cannot start a chat yet.'
      )
    }
  }

  instancesOf(userId: string): string[] {
    return this.db
      .prepare(
        'SELECT bot_id FROM agents_instance WHERE owner_user_id = ? AND gone = 0 AND legacy = 0 AND template_id IS NOT NULL'
      )
      .all(userId)
      .map((r) => str(r.bot_id))
  }
}
