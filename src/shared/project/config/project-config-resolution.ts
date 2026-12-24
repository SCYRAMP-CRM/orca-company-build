import type {
  FloorAgentDefaults,
  FloorConfig,
  FloorConfigSource,
  FloorMcpServerEntry,
  FloorMcpServerOverride,
  FloorSecretDeclaration
} from '../project-config-types'

export type FloorConfigLayerInputs = {
  builtIn?: FloorConfig
  orcaYaml?: FloorConfig
  hostDefaults?: FloorConfig
  projectOverride?: FloorConfig
}

export type ResolvedFloorConfigSources = {
  mcpServers: Record<string, FloorConfigSource>
  disabledSkills: Record<string, FloorConfigSource>
  agentDefaults: Partial<Record<keyof FloorAgentDefaults, FloorConfigSource>>
  instructionsPath?: FloorConfigSource
  secretDeclarations: Record<string, FloorConfigSource>
}

export type ResolvedFloorConfig = {
  effective: {
    mcpServers: Record<string, FloorMcpServerOverride>
    disabledSkills: Record<string, boolean>
    agentDefaults: FloorAgentDefaults
    instructionsPath?: string
    secretDeclarations: FloorSecretDeclaration[]
  }
  sources: ResolvedFloorConfigSources
}

const ORDERED_LAYERS: readonly {
  key: keyof FloorConfigLayerInputs
  source: FloorConfigSource
}[] = [
  { key: 'builtIn', source: 'default' },
  { key: 'orcaYaml', source: 'orca.yaml' },
  { key: 'hostDefaults', source: 'host' },
  { key: 'projectOverride', source: 'project' }
]

function mergeMcpEntry(
  base: FloorMcpServerOverride | undefined,
  entry: FloorMcpServerEntry
): FloorMcpServerOverride {
  if (typeof entry === 'boolean') {
    return { ...base, enabled: entry }
  }
  return {
    ...base,
    ...entry,
    ...(entry.args ? { args: [...entry.args] } : {}),
    ...(entry.envVarNames ? { envVarNames: [...entry.envVarNames] } : {})
  }
}

/** Resolve ProjectConfig across the 4-tier inheritance chain (project > host > orca.yaml > default),
 * using sparse per-name merges for collections so project overrides never clobber future host additions. */
export function resolveFloorConfig(inputs: FloorConfigLayerInputs): ResolvedFloorConfig {
  const mcpServers: Record<string, FloorMcpServerOverride> = {}
  const mcpServerSources: Record<string, FloorConfigSource> = {}
  const disabledSkills: Record<string, boolean> = {}
  const disabledSkillSources: Record<string, FloorConfigSource> = {}
  const agentDefaults: FloorAgentDefaults = {}
  const agentDefaultSources: Partial<Record<keyof FloorAgentDefaults, FloorConfigSource>> = {}
  let instructionsPath: string | undefined
  let instructionsPathSource: FloorConfigSource | undefined
  const secretDeclMap = new Map<string, FloorSecretDeclaration>()
  const secretDeclSources: Record<string, FloorConfigSource> = {}

  for (const { key, source } of ORDERED_LAYERS) {
    const layer = inputs[key]
    if (!layer) {
      continue
    }

    if (layer.mcpServers) {
      for (const [name, entry] of Object.entries(layer.mcpServers)) {
        if (entry === undefined) {
          continue
        }
        mcpServers[name] = mergeMcpEntry(mcpServers[name], entry)
        mcpServerSources[name] = source
      }
    }

    if (layer.disabledSkills) {
      for (const [skillName, disabled] of Object.entries(layer.disabledSkills)) {
        if (typeof disabled !== 'boolean') {
          continue
        }
        disabledSkills[skillName] = disabled
        disabledSkillSources[skillName] = source
      }
    }

    if (layer.agentDefaults) {
      const fields: readonly (keyof FloorAgentDefaults)[] = [
        'agent',
        'model',
        'effort',
        'permissionMode'
      ]
      for (const field of fields) {
        const value = layer.agentDefaults[field]
        if (typeof value === 'string' && value.trim().length > 0) {
          agentDefaults[field] = value.trim()
          agentDefaultSources[field] = source
        }
      }
    }

    if (typeof layer.instructionsPath === 'string' && layer.instructionsPath.trim().length > 0) {
      instructionsPath = layer.instructionsPath.trim()
      instructionsPathSource = source
    }

    if (Array.isArray(layer.secretDeclarations)) {
      for (const decl of layer.secretDeclarations) {
        const name = decl.name.trim()
        if (!name) {
          continue
        }
        const existing = secretDeclMap.get(name)
        secretDeclMap.set(name, {
          ...existing,
          ...decl,
          name
        })
        secretDeclSources[name] = source
      }
    }
  }

  return {
    effective: {
      mcpServers,
      disabledSkills,
      agentDefaults,
      ...(instructionsPath ? { instructionsPath } : {}),
      secretDeclarations: [...secretDeclMap.values()]
    },
    sources: {
      mcpServers: mcpServerSources,
      disabledSkills: disabledSkillSources,
      agentDefaults: agentDefaultSources,
      ...(instructionsPathSource ? { instructionsPath: instructionsPathSource } : {}),
      secretDeclarations: secretDeclSources
    }
  }
}
