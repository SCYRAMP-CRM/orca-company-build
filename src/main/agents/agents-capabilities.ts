import type SyncDatabase from '../sqlite/sync-database'
import type { AgentCapabilityEntry } from '../../shared/agents/agents-execution-contract'
import { AgentsError } from './agents-error'
import type { AgentsObjectStore } from './agents-object-store'
import type { AgentsPorts } from './agents-ports'
import type { AgentSkillDefinition, AgentToolDefinition } from './agents-policy'
import { str, num, isAgentRecord } from './agents-values'

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

export const skillObjectKey = (id: string, version: number): string =>
  `skills/${id}/${version}/SKILL.md`
export const toolObjectKey = (id: string): string => `organisation/tools/${id}.json`

export class AgentsCapabilities {
  constructor(
    private readonly db: SyncDatabase,
    private readonly store: AgentsObjectStore,
    private readonly ports: AgentsPorts
  ) {}

  skillCatalog(): Map<string, AgentSkillDefinition> {
    const out = new Map<string, AgentSkillDefinition>()
    for (const [id, text] of Object.entries(this.ports.builtinSkills())) {
      out.set(id, { id, text })
    }
    for (const row of this.db
      .prepare(
        `SELECT ref_id, MAX(version) AS v, object_key FROM agents_capability WHERE kind = 'skill' GROUP BY ref_id`
      )
      .all()) {
      const text = this.store.getText(skillObjectKey(str(row.ref_id), num(row.v)))
      if (text !== null) {
        out.set(str(row.ref_id), { id: str(row.ref_id), text })
      }
    }
    return out
  }

  toolCatalog(): Map<string, AgentToolDefinition> {
    const out = new Map<string, AgentToolDefinition>()
    for (const row of this.db
      .prepare(`SELECT ref_id FROM agents_capability WHERE kind = 'tool' GROUP BY ref_id`)
      .all()) {
      const raw = this.store.getText(toolObjectKey(str(row.ref_id)))
      try {
        const parsed: unknown = JSON.parse(raw ?? 'null')
        if (
          isAgentRecord(parsed) &&
          typeof parsed.name === 'string' &&
          ID.test(parsed.name) &&
          typeof parsed.url === 'string'
        ) {
          const url = new URL(parsed.url)
          if (!/^https?:$/.test(url.protocol) || url.username || url.password) {
            continue
          }
          out.set(str(row.ref_id), { id: str(row.ref_id), name: parsed.name, url: parsed.url })
        }
      } catch {
        // A damaged definition counts as not defined.
      }
    }
    return out
  }

  listCapabilities(): AgentCapabilityEntry[] {
    const out: AgentCapabilityEntry[] = Object.keys(this.ports.builtinSkills()).map((id) => ({
      kind: 'skill' as const,
      id,
      version: 1,
      source: 'builtin' as const
    }))
    for (const row of this.db
      .prepare(
        'SELECT kind, ref_id, MAX(version) AS v FROM agents_capability GROUP BY kind, ref_id ORDER BY kind, ref_id'
      )
      .all()) {
      out.push({
        kind: row.kind === 'tool' ? 'tool' : 'skill',
        id: str(row.ref_id),
        version: num(row.v),
        source: 'owner'
      })
    }
    return out
  }

  putCapability(
    userId: string,
    input:
      | { kind: 'skill'; id: string; text: string }
      | { kind: 'tool'; id: string; name: string; url: string }
  ): AgentCapabilityEntry {
    if (!ID.test(input.id)) {
      throw new AgentsError('invalid_argument', 'An id of letters, digits, - and _ is required.')
    }
    const now = this.ports.now()
    if (input.kind === 'skill') {
      if (!input.text.trim() || input.text.length > 100_000) {
        throw new AgentsError('invalid_argument', 'A skill needs text of up to 100,000 characters.')
      }
      const version =
        num(
          this.db
            .prepare(
              `SELECT MAX(version) AS v FROM agents_capability WHERE kind = 'skill' AND ref_id = ?`
            )
            .get(input.id)?.v
        ) + 1
      const key = skillObjectKey(input.id, version)
      this.store.put(key, input.text)
      this.db
        .prepare(
          `INSERT INTO agents_capability (kind, ref_id, version, object_key, created_by, created_at) VALUES ('skill', ?, ?, ?, ?, ?)`
        )
        .run(input.id, version, key, userId, now)
      return { kind: 'skill', id: input.id, version, source: 'owner' }
    }
    if (!ID.test(input.name)) {
      throw new AgentsError(
        'invalid_argument',
        'A tool name of letters, digits, - and _ is required.'
      )
    }
    let url: URL
    try {
      url = new URL(input.url)
    } catch {
      throw new AgentsError('invalid_argument', 'A tool needs an http or https URL.')
    }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) {
      throw new AgentsError(
        'invalid_argument',
        'A tool URL must be http(s) with no embedded credentials; the person using it signs in themselves.'
      )
    }
    const key = toolObjectKey(input.id)
    this.store.put(key, JSON.stringify({ name: input.name, url: input.url }, null, 2))
    this.db
      .prepare(
        `INSERT OR REPLACE INTO agents_capability (kind, ref_id, version, object_key, created_by, created_at) VALUES ('tool', ?, 1, ?, ?, ?)`
      )
      .run(input.id, key, userId, now)
    return { kind: 'tool', id: input.id, version: 1, source: 'owner' }
  }

  // ---- authorization -----------------------------------------------------------------------------

  authorizedFor(userId: string): {
    skills: ReadonlySet<string> | '*'
    tools: ReadonlySet<string> | '*'
  } {
    const user = this.db.prepare('SELECT role FROM agents_user WHERE user_id = ?').get(userId)
    if (user?.role === 'owner') {
      return { skills: '*', tools: '*' }
    }
    const grants = this.db
      .prepare('SELECT kind, ref_id FROM agents_capability_grant WHERE user_id = ?')
      .all(userId)
    const pick = (kind: string): ReadonlySet<string> | '*' => {
      const refs = grants.filter((g) => g.kind === kind).map((g) => str(g.ref_id))
      return refs.includes('*') ? '*' : new Set(refs)
    }
    return { skills: pick('skill'), tools: pick('tool') }
  }

  setGrants(userId: string, kind: 'skill' | 'tool', refs: string[]): void {
    this.db
      .prepare('DELETE FROM agents_capability_grant WHERE user_id = ? AND kind = ?')
      .run(userId, kind)
    for (const ref of new Set(refs)) {
      this.db
        .prepare('INSERT INTO agents_capability_grant (user_id, kind, ref_id) VALUES (?, ?, ?)')
        .run(userId, kind, ref)
    }
  }
}
