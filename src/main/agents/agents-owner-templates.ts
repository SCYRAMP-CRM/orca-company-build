import type { AgentsLegacy } from './agents-legacy'
import { reviewPrivateItem } from './agents-private-origin'
import { reconcileOwnerItems } from './agents-owner-item-review'
import { maintainOwnerRegistry } from './agents-owner-registry'
import { ownerRequest, reviewOwnerTemplates } from './agents-owner-template-review'
import type {
  MaintenanceRequest,
  MaintenanceResult
} from '../../shared/agents/owner-template-maintenance'
import type { AgentTemplateContent } from '../../shared/agents/agents-contract'
import { AgentsError } from './agents-error'
import { templateContentKey } from './agents-object-store'
import type { AgentActor, AgentBotLite } from './agents-ports'
import type { AgentsRepository } from './agents-repository'
import type { AgentsTemplates } from './agents-templates'
import type { AgentsUsers } from './agents-users'
import { deterministicId } from './agents-values'

export type OwnerTemplateTarget = { instanceId: string; expectedName: string }
type Change = 'created' | 'linked' | 'reverted' | 'untouched'
type Result = { instanceId: string; change: Change }
type File = { id: string; key: string; text: string }

const engineKey = (id: string) => `owner-template-engine:${id}`

export function ownerTemplateEngine(repo: AgentsRepository, id: string) {
  const value = repo.db
    .prepare('SELECT value FROM agents_meta WHERE key = ?')
    .get(engineKey(id))?.value
  return value === 'codex' || value === 'claude' || value === 'opencode' ? value : undefined
}

// Only the approved display name and provider family cross from the existing bot.
const initialContent: AgentTemplateContent = {
  instructions:
    'Clarify the requested outcome and constraints. Work within the current assignment, verify the result and explain what remains open.',
  context:
    'Use only information available to this instance. Ask for missing context before relying on it.',
  memory: 'own',
  tools: [],
  skills: []
}

function files(id: string): File[] {
  return [
    { id, key: templateContentKey(id, 1, 'instructions.md'), text: initialContent.instructions },
    { id, key: templateContentKey(id, 1, 'context.md'), text: initialContent.context }
  ]
}

function conflict(): never {
  throw new AgentsError('template_changed', 'The selected instance or its template needs review.')
}

/** Explicit local maintenance. No discovery by name, bot writes or provider activity. */
export class AgentsOwnerTemplates {
  constructor(
    private readonly repo: AgentsRepository,
    private readonly users: AgentsUsers,
    private readonly templates: AgentsTemplates,
    private readonly legacy: AgentsLegacy
  ) {}

  maintain(input: unknown): MaintenanceResult {
    const { owner, request } = ownerRequest(this.users, input)
    const { manifest, action, review } = request
    const { repo, users, legacy } = this
    if (action === 'protect-item' || action === 'index-protected') {
      return reviewPrivateItem(repo, users, owner, request)
    }
    if (action === 'reconcile-items') {
      return reconcileOwnerItems(repo, users, legacy, owner, request, initialContent)
    }
    if (action === 'register-instance' || action === 'sync-name') {
      return maintainOwnerRegistry(repo, users, owner, request, initialContent)
    }
    return this.execute(owner, manifest.targets, action, review)
  }

  run(
    actor: AgentActor,
    targets: readonly OwnerTemplateTarget[],
    mode: 'setup' | 'rollback'
  ): Result[] {
    return this.execute(actor, targets, mode).rows.map(({ instanceId, change }) => ({
      instanceId,
      change
    }))
  }

  private execute(
    actor: AgentActor,
    targets: readonly OwnerTemplateTarget[],
    mode: 'setup' | 'rollback',
    review?: MaintenanceRequest['review']
  ) {
    const written: File[] = []
    const retired: File[] = []
    try {
      const results = this.repo.transaction(() => {
        this.users.requireCurrent(actor)
        this.users.requireOwner(actor)
        if (
          this.repo.creating ||
          !targets.length ||
          (mode !== 'setup' && mode !== 'rollback') ||
          new Set(targets.map((t) => t.instanceId)).size !== targets.length
        ) {
          throw new AgentsError(
            'invalid_argument',
            'Select distinct existing instances while creation is idle.'
          )
        }
        const { dryRun, bots, reviewId } = reviewOwnerTemplates(
          this.repo,
          actor,
          targets,
          mode,
          initialContent,
          review
        )
        const rows = targets.map((target, index) => ({
          instanceId: target.instanceId,
          expectedName: target.expectedName,
          engine: bots[index].agent,
          change: this.change(actor, target, mode, written, retired, bots[index], dryRun)
        }))
        return { action: mode, dryRun, rows, ...(dryRun ? { reviewId } : {}) }
      })
      this.clean(retired)
      return results
    } catch (error) {
      this.clean(written)
      throw error
    }
  }

  private referenced(id: string, instanceId: string): boolean {
    const { db } = this.repo
    return Boolean(
      db
        .prepare('SELECT 1 FROM agents_instance WHERE template_id = ? AND bot_id != ?')
        .get(id, instanceId) ||
      db.prepare('SELECT 1 FROM agents_issue WHERE origin_template_id = ?').get(id) ||
      db.prepare('SELECT 1 FROM agents_private_origin WHERE template_id=?').get(id) ||
      db.prepare('SELECT 1 FROM agents_instance_exec WHERE template_id = ?').get(id) ||
      db.prepare('SELECT 1 FROM agents_template_access WHERE template_id = ?').get(id) ||
      db.prepare('SELECT 1 FROM agents_request WHERE instr(result_json, ?) > 0').get(id) ||
      this.repo.ports.bots.list().some((bot) => bot.templateId === id)
    )
  }

  private change(
    actor: AgentActor,
    { instanceId, expectedName }: OwnerTemplateTarget,
    mode: 'setup' | 'rollback',
    written: File[],
    retired: File[],
    bot: AgentBotLite,
    dryRun: boolean
  ): Change {
    const { db, ports, store } = this.repo
    const row = db
      .prepare('SELECT * FROM agents_instance WHERE bot_id = ? AND owner_user_id = ? AND gone = 0')
      .get(instanceId, actor.userId)
    if (!row) {
      throw new AgentsError('not_found', 'Agent not found.')
    }
    const id = deterministicId(
      'tpl',
      actor,
      'owner-templates',
      JSON.stringify([actor.orgId, instanceId])
    )
    if (row.template_id != null || row.template_version != null) {
      const linked = db
        .prepare(`SELECT 1 FROM agents_template t JOIN agents_template_version v
        ON v.template_id = t.id WHERE t.id = ? AND v.version = ?`)
        .get(String(row.template_id), Number(row.template_version))
      if (!linked || row.template_id == null || row.template_version == null) {
        conflict()
      }
      if (row.template_id !== id) {
        return 'untouched'
      }
      if (
        row.legacy !== 1 ||
        row.creator_user_id !== actor.userId ||
        !ownerTemplateEngine(this.repo, id)
      ) {
        conflict()
      }
      if (mode === 'setup') {
        const first = db
          .prepare(`SELECT 1 FROM agents_template t JOIN agents_template_version v ON t.id = v.template_id
          WHERE t.id = ? AND t.origin = 'custom' AND t.owner_user_id = ? AND t.creator_user_id = ?
          AND v.version = 1 AND v.created_by_user_id = ? AND v.instructions_key = ? AND v.context_key = ?
          AND EXISTS (SELECT 1 FROM agents_template_version x WHERE x.template_id = t.id AND x.version = t.current_version)`)
          .get(id, actor.userId, actor.userId, actor.userId, ...files(id).map((f) => f.key))
        if (!first || !files(id).every((f) => store.matches(f.key, f.text))) {
          conflict()
        }
        return 'linked'
      }
      if (row.template_version !== 1 || this.referenced(id, instanceId)) {
        return 'untouched'
      }
      const pristine = db
        .prepare(`SELECT 1 FROM agents_template t JOIN agents_template_version v ON t.id = v.template_id
        WHERE t.id = ? AND t.origin = 'custom' AND t.owner_user_id = ? AND t.creator_user_id = ?
        AND t.name = ? AND t.current_version = 1 AND t.created_at = t.updated_at
        AND v.version = 1 AND v.created_by_user_id = ? AND v.skills_json = '[]' AND v.tools_json = '[]'
        AND v.memory = 'own' AND v.note IS NULL AND v.instructions_key = ? AND v.context_key = ?
        AND NOT EXISTS (SELECT 1 FROM agents_template_version x WHERE x.template_id = t.id AND x.version != 1)`)
        .get(
          id,
          actor.userId,
          actor.userId,
          expectedName,
          actor.userId,
          ...files(id).map((f) => f.key)
        )
      if (!pristine || !files(id).every((f) => store.matches(f.key, f.text))) {
        return 'untouched'
      }
      if (dryRun) {
        return 'reverted'
      }
      db.prepare(
        'UPDATE agents_instance SET template_id = NULL, template_version = NULL WHERE bot_id = ?'
      ).run(instanceId)
      db.prepare('DELETE FROM agents_template_version WHERE template_id = ? AND version = 1').run(
        id
      )
      db.prepare('DELETE FROM agents_template WHERE id = ?').run(id)
      db.prepare('DELETE FROM agents_meta WHERE key = ?').run(engineKey(id))
      retired.push(...files(id))
      return 'reverted'
    }
    if (mode === 'rollback') {
      return 'untouched'
    }
    if (
      row.legacy !== 1 ||
      row.name !== bot.name ||
      bot.templateId ||
      row.creator_user_id !== actor.userId ||
      !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .&()'-]{0,79}$/u.test(expectedName)
    ) {
      conflict()
    }

    if (
      db.prepare('SELECT 1 FROM agents_template WHERE id = ?').get(id) ||
      db.prepare('SELECT 1 FROM agents_template_version WHERE template_id = ?').get(id) ||
      db.prepare('SELECT 1 FROM agents_meta WHERE key = ?').get(engineKey(id)) ||
      db.prepare('SELECT 1 FROM agents_instance_exec WHERE instance_id = ?').get(instanceId) ||
      this.referenced(id, instanceId)
    ) {
      conflict()
    }
    for (const file of files(id)) {
      if (store.has(file.key)) {
        if (!store.matches(file.key, file.text)) {
          conflict()
        }
      } else if (!dryRun) {
        written.push(file)
      }
    }
    if (dryRun) {
      return 'created'
    }
    const now = ports.now()
    this.templates.writeVersion(id, 1, actor.userId, initialContent, undefined)
    db.prepare(`INSERT INTO agents_template
      (id, name, origin, creator_user_id, owner_user_id, current_version, created_at, updated_at)
      VALUES (?, ?, 'custom', ?, ?, 1, ?, ?)`).run(
      id,
      expectedName,
      actor.userId,
      actor.userId,
      now,
      now
    )
    db.prepare('INSERT INTO agents_meta (key, value) VALUES (?, ?)').run(engineKey(id), bot.agent)
    // A bot can change provider after its record was made; the link records what it runs now.
    db.prepare(
      'UPDATE agents_instance SET template_id = ?, template_version = 1, engine = ? WHERE bot_id = ?'
    ).run(id, bot.agent, instanceId)
    return 'created'
  }

  // Recheck under the writer lock in case a retry has already adopted the objects.
  private clean(candidates: File[]): void {
    if (!candidates.length) {
      return
    }
    this.repo.transaction(() => {
      for (const { id, key, text } of candidates) {
        const owned = this.repo.db
          .prepare(`SELECT 1 FROM agents_template_version
          WHERE template_id = ? OR instructions_key = ? OR context_key = ?`)
          .get(id, key, key)
        if (!owned) {
          this.repo.store.removeMatching(key, text)
        }
      }
    })
  }
}
