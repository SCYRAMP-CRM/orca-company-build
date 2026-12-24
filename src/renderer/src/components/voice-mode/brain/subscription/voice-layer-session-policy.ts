// Pure choices for the auxiliary session: which model it runs and whether its permission mode holds.
import type { AgentSessionModelOption } from '../../../../../../shared/agent-session/options/model-catalog/agent-session-model-option'

export type VoiceLayerModelChoice = { model: string; effort?: string }

const EFFORT_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

function lowestEffort(option: AgentSessionModelOption | undefined): string | undefined {
  const values = option?.efforts.map((choice) => choice.value) ?? []
  if (values.length === 0) {
    return undefined
  }
  const ranked = values
    .map((value) => ({ value, rank: EFFORT_ORDER.indexOf(value) }))
    .filter((entry) => entry.rank >= 0)
    .sort((left, right) => left.rank - right.rank)
  return ranked[0]?.value ?? values[0]
}

/** Codex model families by how quickly they answer, fastest first. The catalog gives no speed; on
 *  the test host luna answered in about 1.1-1.3 s, terra 1.3-2.0 s and the default astra 2.2-2.9 s. */
const CODEX_FAST_NAMES = [/spark/i, /nano/i, /mini/i, /luna/i, /terra/i]

function fastestListed(
  agent: 'claude' | 'codex',
  catalog: readonly AgentSessionModelOption[]
): AgentSessionModelOption | undefined {
  if (agent === 'claude') {
    return (
      catalog.find((option) => option.id === 'haiku') ??
      catalog.find((option) => /haiku/i.test(option.id))
    )
  }
  for (const name of CODEX_FAST_NAMES) {
    const match = catalog.find((option) => name.test(option.id))
    if (match) {
      return match
    }
  }
  return catalog.find((option) => option.isDefault) ?? catalog[0]
}

/** The configured model, else the fastest one the catalog lists; effort only where the entry
 *  lists one (its lowest), and never for Claude Haiku. */
export function pickVoiceLayerModel(
  agent: 'claude' | 'codex',
  configured: string | null,
  catalog: readonly AgentSessionModelOption[]
): VoiceLayerModelChoice | null {
  const entry = configured
    ? catalog.find((option) => option.id === configured)
    : fastestListed(agent, catalog)
  const model = configured ?? entry?.id ?? (agent === 'claude' ? 'haiku' : null)
  if (!model) {
    return null
  }
  const effort = lowestEffort(entry)
  return effort ? { model, effort } : { model }
}

export type VoiceLayerPermissionFields = {
  permissionMode?: string
  runningPermissionMode?: string
}

/** 'ask' only when every mode the host reports is `ask`; 'unknown' when it reports none. */
export function voiceLayerPermissionVerdict(
  fields: VoiceLayerPermissionFields | undefined
): 'ask' | 'other' | 'unknown' {
  const modes = [fields?.permissionMode, fields?.runningPermissionMode].filter(
    (mode): mode is string => typeof mode === 'string' && mode.length > 0
  )
  if (modes.length === 0) {
    return 'unknown'
  }
  return modes.every((mode) => mode === 'ask') ? 'ask' : 'other'
}
