// What an Agent Instance really runs with: its pinned template version's instructions, context, skills, tools and memory,
// cut down to what the person who owns the instance is authorized to use on this host. Anything the template asks for that
// is not defined, not authorized or not supported is denied and listed here, never silently widened.
import type { AgentRequestKey } from './agents-contract'

export type AgentDeniedCapability = {
  kind: 'skill' | 'tool' | 'memory'
  ref: string
  reason: 'not_defined' | 'not_authorized' | 'unsupported'
}

export type AgentExecutionView = {
  /** `pending` until the first apply; `failed` means nothing from the template is trusted to be in force. */
  state: 'applied' | 'failed' | 'pending'
  templateId: string | null
  templateVersion: number | null
  appliedAt: number | null
  instructions: boolean
  context: boolean
  skills: string[]
  tools: string[]
  memory: 'none' | 'own'
  denied: AgentDeniedCapability[]
  /** Plain sentences the page shows next to the instance. */
  limitations: string[]
}

export type AgentCapabilityEntry = {
  kind: 'skill' | 'tool'
  id: string
  version: number
  source: 'builtin' | 'owner'
}

export type AgentsExecutionRpc = {
  'agents.capabilities.list': [void, { capabilities: AgentCapabilityEntry[] }]
  /** Owner only. A skill is text (SKILL.md); a tool is an MCP server URL without credentials. Stored under scoped object keys. */
  'agents.capabilities.put': [
    (
      | { kind: 'skill'; id: string; text: string }
      | { kind: 'tool'; id: string; name: string; url: string }
    ),
    AgentCapabilityEntry
  ]
  /** Owner only: skills/tools a member may put on instances (`*` = all of that kind). Applies to their instances at once. */
  'agents.users.setCapabilityGrants': [
    { userId: string; kind: 'skill' | 'tool'; refs: string[] },
    { userId: string; kind: 'skill' | 'tool'; refs: string[] }
  ]
  /** Moves an instance to another version of its template (default: the newest) and re-applies it. */
  'agents.instances.upgrade': [
    { instanceId: string; templateVersion?: number } & AgentRequestKey,
    AgentExecutionView
  ]
  'agents.instances.execution': [{ instanceId: string }, AgentExecutionView]
}
