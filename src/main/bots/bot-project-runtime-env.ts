import type { Bot } from '../../shared/bot-types'
import {
  resolveFloorRuntimeContext,
  type FloorRuntimeContextStore,
  type ResolveFloorRuntimeContextArgs
} from '../runtime/project-context/project-runtime-context-resolver'

export type BotFloorRuntimeEnvStore = Partial<FloorRuntimeContextStore>

export type ResolvedBotFloorRuntimeEnv = {
  env: Record<string, string>
  effectiveSkillRepoIds: string[]
}

function hasFloorStoreMethods(
  store: BotFloorRuntimeEnvStore | undefined
): store is FloorRuntimeContextStore {
  return Boolean(store?.getRepo && store?.getProjects && store?.getProjectHostSetups)
}

export function mergeBotEffectiveSkillRepoIds(
  bot: Pick<Bot, 'projectId' | 'skillProjects'>,
  store: BotFloorRuntimeEnvStore | undefined
): string[] {
  const base = [...(bot.skillProjects ?? [])]
  if (!bot.projectId || !hasFloorStoreMethods(store)) {
    return base
  }
  const floor = store.getProjects().find((entry) => entry.id === bot.projectId)
  if (!floor) {
    return base
  }
  const seen = new Set<string>(base)
  const out: string[] = []
  const addRepoId = (repoId: string | null | undefined): void => {
    if (!repoId || seen.has(repoId)) {
      return
    }
    seen.add(repoId)
    out.push(repoId)
  }
  for (const member of floor.members ?? []) {
    addRepoId(member.repoId)
  }
  for (const repoId of floor.sourceRepoIds ?? []) {
    addRepoId(repoId)
  }
  for (const setup of store.getProjectHostSetups()) {
    if (setup.projectId === floor.id) {
      addRepoId(setup.repoId)
    }
  }
  return [...out, ...base]
}

/** Returns the set of skill names explicitly disabled by the bot's bound Project config. */
export function getBotFloorDisabledSkills(
  bot: Pick<Bot, 'projectId'>,
  store: BotFloorRuntimeEnvStore | undefined
): ReadonlySet<string> {
  if (!bot.projectId || !store?.getProjects) {
    return new Set()
  }
  const floor = store.getProjects().find((entry) => entry.id === bot.projectId)
  const disabled = floor?.config?.disabledSkills
  if (!disabled) {
    return new Set()
  }
  return new Set(
    Object.entries(disabled)
      .filter(([, isDisabled]) => isDisabled === true)
      .map(([name]) => name)
  )
}

/** Resolves a bot session's project envVars. Never seals owner secrets into long-lived bot processes. */
export async function resolveBotSessionEnv(
  bot: Pick<Bot, 'id' | 'projectId' | 'projectSecretGrants' | 'skillProjects'> | null,
  store: BotFloorRuntimeEnvStore | undefined
): Promise<Record<string, string>> {
  if (!bot?.projectId) {
    return {}
  }
  const resolved = await resolveBotFloorRuntimeEnv({
    bot,
    store,
    isOwnerTurn: false
  })
  return resolved.env
}

/** Resolves a Bot's Project envVars and granted secrets. Fails closed if an owner-turn granted secret is unbound or fails resolution. */
export async function resolveBotFloorRuntimeEnv(args: {
  bot: Pick<Bot, 'id' | 'projectId' | 'projectSecretGrants' | 'skillProjects'>
  store: BotFloorRuntimeEnvStore | undefined
  isOwnerTurn: boolean
  resolveSecrets?: ResolveFloorRuntimeContextArgs['resolveSecrets']
}): Promise<ResolvedBotFloorRuntimeEnv> {
  const { bot, store, isOwnerTurn } = args
  if (!bot.projectId || !hasFloorStoreMethods(store)) {
    return {
      env: {},
      effectiveSkillRepoIds: [...(bot.skillProjects ?? [])]
    }
  }

  const context = await resolveFloorRuntimeContext({
    store,
    projectId: bot.projectId,
    principal: {
      kind: 'bot',
      isOwnerTurn,
      secretGrants: bot.projectSecretGrants
    },
    stage: 'runtime',
    timeoutMs: 5_000,
    resolveSecrets: args.resolveSecrets
  })

  if (isOwnerTurn && context.timedOut) {
    throw new Error(
      'Bot cannot run because resolving granted Project secrets timed out on this host. Check your secret manager session and try again.'
    )
  }

  if (
    isOwnerTurn &&
    (context.missingRequiredSecrets.length > 0 || context.failedRequiredSecrets.length > 0)
  ) {
    const missing = context.missingRequiredSecrets
    const failed = context.failedRequiredSecrets.map((entry) => entry.name)
    const names = [...missing, ...failed].join(', ')
    throw new Error(
      `Bot cannot run with granted Project secrets unavailable on this host: ${names}. Bind them in Project Settings → Secrets & environment.`
    )
  }

  const seen = new Set<string>()
  const effectiveSkillRepoIds: string[] = []
  for (const id of [...context.primaryMemberRepoIds, ...(bot.skillProjects ?? [])]) {
    if (!seen.has(id)) {
      seen.add(id)
      effectiveSkillRepoIds.push(id)
    }
  }

  return {
    env: context.env,
    effectiveSkillRepoIds
  }
}
