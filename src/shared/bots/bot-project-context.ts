import type { Bot } from './bot-record-schemas'
import type {
  Floor,
  ProjectAgentDefaults,
  ProjectMcpServerEntry,
  ProjectMember
} from '../project/project-types'

export type ResolvedBotFloorContext = {
  /** 'standalone' when no Project is bound (bot operates in its home folder as before). */
  mode: 'standalone' | 'project'
  project: Floor | null
  members: readonly ProjectMember[]
  /** Effective repo IDs whose skills this bot loads (combines bound Project repos + explicit skillProjects). */
  effectiveSkillRepoIds: readonly string[]
  /** Explicit owner-granted secret names intersected with the Project's declared secrets (empty on non-owner turns). */
  grantedSecretNames: readonly string[]
  mcpServers?: Record<string, ProjectMcpServerEntry>
  agentDefaults?: ProjectAgentDefaults
  instructionsPath?: string
}

export function resolveBotFloorContext(args: {
  bot: Pick<Bot, 'projectId' | 'projectSecretGrants' | 'skillProjects'>
  projects: readonly Floor[]
  /** Required: non-owner turns (e.g. teammates in Slack/Linear) must explicitly pass false so secrets never leak. */
  isOwnerTurn: boolean
  /** Optional secret names declared in repo `orca.yaml` in addition to `project.config.secretDeclarations`. */
  extraDeclaredSecretNames?: readonly string[]
}): ResolvedBotFloorContext {
  const explicitSkillRepos = args.bot.skillProjects ?? []
  const floorId = args.bot.projectId?.trim()
  if (!floorId) {
    return {
      mode: 'standalone',
      project: null,
      members: [],
      effectiveSkillRepoIds: [...explicitSkillRepos],
      grantedSecretNames: []
    }
  }

  const floor = args.projects.find((entry) => entry.id === floorId) ?? null
  if (!floor) {
    return {
      mode: 'standalone',
      project: null,
      members: [],
      effectiveSkillRepoIds: [...explicitSkillRepos],
      grantedSecretNames: []
    }
  }

  const memberRepoIds = (floor.members ?? [])
    .map((member) => member.repoId?.trim())
    .filter((repoId): repoId is string => Boolean(repoId))
  const effectiveSkillRepoIds = [
    ...new Set([...floor.sourceRepoIds, ...memberRepoIds, ...explicitSkillRepos])
  ]

  const declaredSecretNames = new Set([
    ...(floor.config?.secretDeclarations ?? []).map((decl) => decl.name),
    ...(args.extraDeclaredSecretNames ?? [])
  ])
  const grantedSecretNames = args.isOwnerTurn
    ? [
        ...new Set(
          (args.bot.projectSecretGrants ?? []).filter((name) => declaredSecretNames.has(name))
        )
      ]
    : []

  return {
    mode: 'project',
    project: floor,
    members: floor.members ?? [],
    effectiveSkillRepoIds,
    grantedSecretNames,
    ...(floor.config?.mcpServers ? { mcpServers: floor.config.mcpServers } : {}),
    ...(floor.config?.agentDefaults ? { agentDefaults: floor.config.agentDefaults } : {}),
    ...(floor.config?.instructionsPath ? { instructionsPath: floor.config.instructionsPath } : {})
  }
}

export function normalizeBotFloorUpdate<
  T extends { projectId?: string | null; projectSecretGrants?: string[] }
>(existingFloorId: string | null | undefined, updates: T): T {
  return updates.projectId !== undefined &&
    updates.projectId !== (existingFloorId ?? null) &&
    updates.projectSecretGrants === undefined
    ? { ...updates, projectSecretGrants: [] }
    : updates
}
