// The effective capabilities of an instance: what its pinned template version asks for, intersected with what exists on
// this host (defined skills, approved tools) and what its owner is authorized to use, minus what this host cannot
// enforce. Pure: the same inputs always give the same policy and hash, so applying it twice changes nothing.
import { createHash } from 'node:crypto'
import type {
  AgentDeniedCapability,
  AgentExecutionView
} from '../../shared/agents/agents-execution-contract'
import type { AgentTemplateContent } from '../../shared/agents/agents-contract'

export type AgentToolDefinition = { id: string; name: string; url: string }
export type AgentSkillDefinition = { id: string; text: string }

export type PolicyInput = {
  templateId: string
  templateName: string
  templateVersion: number
  content: AgentTemplateContent
  /** Skills that are defined on this host (built-in or owner-approved), by id. */
  skills: ReadonlyMap<string, AgentSkillDefinition>
  /** Tools the owner approved, by id. */
  tools: ReadonlyMap<string, AgentToolDefinition>
  /** What the instance's owner may use: `*` for the host owner, else the granted ids. */
  authorized: { skills: ReadonlySet<string> | '*'; tools: ReadonlySet<string> | '*' }
}

export type AgentPolicy = {
  templateId: string
  templateVersion: number
  /** The text written into the instance's instructions (SOUL.md) between Orca's markers. */
  instructionsBlock: string
  skills: AgentSkillDefinition[]
  tools: AgentToolDefinition[]
  memory: 'none' | 'own'
  denied: AgentDeniedCapability[]
  limitations: string[]
  hash: string
}

const allowed = (set: ReadonlySet<string> | '*', id: string): boolean => set === '*' || set.has(id)

export const AGENTS_BLOCK_BEGIN = '<!-- orca-agents:begin -->'
export const AGENTS_BLOCK_END = '<!-- orca-agents:end -->'

export function computePolicy(input: PolicyInput): AgentPolicy {
  const denied: AgentDeniedCapability[] = []
  const skills: AgentSkillDefinition[] = []
  for (const id of [...new Set(input.content.skills)].toSorted()) {
    const definition = input.skills.get(id)
    if (!definition) {
      denied.push({ kind: 'skill', ref: id, reason: 'not_defined' })
    } else if (!allowed(input.authorized.skills, id)) {
      denied.push({ kind: 'skill', ref: id, reason: 'not_authorized' })
    } else {
      skills.push(definition)
    }
  }
  const tools: AgentToolDefinition[] = []
  for (const id of [...new Set(input.content.tools)].toSorted()) {
    const definition = input.tools.get(id)
    if (!definition) {
      denied.push({ kind: 'tool', ref: id, reason: 'not_defined' })
    } else if (!allowed(input.authorized.tools, id)) {
      denied.push({ kind: 'tool', ref: id, reason: 'not_authorized' })
    } else {
      tools.push(definition)
    }
  }
  // Shared Floor memory cannot be enforced here: run without memory rather than with a wider one.
  const memory: 'none' | 'own' = input.content.memory === 'own' ? 'own' : 'none'
  const limitations: string[] = []
  if (input.content.memory === 'shared-floor') {
    denied.push({ kind: 'memory', ref: 'shared-floor', reason: 'unsupported' })
    limitations.push('Shared Floor memory is not supported yet, so this agent runs without memory.')
  }
  if (memory === 'none') {
    limitations.push(
      'Memory is off: the agent is told not to write MEMORY.md or memory notes and its nightly tidy-up is off.'
    )
  }
  for (const entry of denied) {
    if (entry.kind === 'skill') {
      limitations.push(
        `Skill "${entry.ref}" is not applied: ${entry.reason === 'not_defined' ? 'no definition exists on this host' : 'its owner is not authorized to use it'}.`
      )
    } else if (entry.kind === 'tool') {
      limitations.push(
        `Tool "${entry.ref}" is not applied: ${entry.reason === 'not_defined' ? 'the owner has not approved it on this host' : 'its owner is not authorized to use it'}.`
      )
    }
  }
  limitations.push(
    'The agent never receives the host owner\u2019s own tool list; it has only the tools listed above.'
  )
  const lines = [
    AGENTS_BLOCK_BEGIN,
    `## Agent Template: ${input.templateName} (version ${input.templateVersion})`,
    '',
    input.content.instructions.trim() || '(no instructions)',
    ...(input.content.context.trim() ? ['', '### Context', '', input.content.context.trim()] : []),
    '',
    '### Limits set by Orca',
    `- Skills in force: ${skills.length ? skills.map((s) => s.id).join(', ') : 'none'}.`,
    `- Tools in force: ${tools.length ? tools.map((t) => t.id).join(', ') : 'none'}.`,
    memory === 'none'
      ? '- Memory: off. Do not write MEMORY.md or notes under memory/ in this agent.'
      : '- Memory: its own MEMORY.md only.',
    AGENTS_BLOCK_END
  ]
  const instructionsBlock = lines.join('\n')
  const hash = createHash('sha256')
    .update(
      JSON.stringify({
        t: input.templateId,
        v: input.templateVersion,
        b: instructionsBlock,
        s: skills,
        o: tools,
        m: memory,
        d: denied
      })
    )
    .digest('hex')
    .slice(0, 32)
  return {
    templateId: input.templateId,
    templateVersion: input.templateVersion,
    instructionsBlock,
    skills,
    tools,
    memory,
    denied,
    limitations,
    hash
  }
}

export function viewOfPolicy(
  policy: AgentPolicy,
  state: AgentExecutionView['state'],
  appliedAt: number | null
): AgentExecutionView {
  return {
    state,
    templateId: policy.templateId,
    templateVersion: policy.templateVersion,
    appliedAt,
    instructions: true,
    context: true,
    skills: policy.skills.map((s) => s.id),
    tools: policy.tools.map((t) => t.id),
    memory: policy.memory,
    denied: policy.denied,
    limitations: policy.limitations
  }
}
