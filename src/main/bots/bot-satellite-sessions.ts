import type { AgentChatScope } from '../../shared/agents/agents-contract'
import type { Bot } from '../../shared/bot-types'
import { botLinkedSkillsFolder } from './bot-skill-projects'

export type AgentSessionScope = AgentChatScope & { workspaceId: string }

export function sessionSkillKey(botId: string, scope?: AgentSessionScope | null): string {
  return scope?.floorId && scope.instanceId === botId ? `${botId}-${scope.workspaceId}` : botId
}

export function scopedBot(bot: Bot, scope?: AgentChatScope | null): Bot {
  if (!scope?.floorId || scope.instanceId !== bot.id || scope.floorId === bot.projectId) {
    return bot
  }
  return { ...bot, projectId: scope.floorId, projectSecretGrants: undefined }
}

/** Keep each Floor's effective project and linked skills separate without mutating the bot. */
export function botSatelliteSessions(
  botById: (id: string) => Bot | undefined,
  agentScope?: (sessionId: string, workspaceId?: string) => AgentSessionScope | null
) {
  const sessionBot = (botId: string, sessionId: string) => {
    const bot = botById(botId)
    return bot && scopedBot(bot, agentScope?.(sessionId))
  }
  const linkedFolder = (botId: string, sessionId: string) =>
    botLinkedSkillsFolder(sessionSkillKey(botId, agentScope?.(sessionId)))

  return { scopedBot, sessionBot, linkedFolder }
}

export function withFloorChatRole(
  instructions: string | null,
  scope?: AgentChatScope | null
): string | null {
  if (!instructions || !scope?.floorId) {
    return instructions
  }
  const role = scope.leadChatId
    ? `You are a worker on this Floor. Report progress and completion to your lead using Orca's orchestration send to this bot with --chat ${scope.leadChatId}.`
    : 'You are a lead for this Floor. Use Orca worker-start for delegated work so workers report to this chat.'
  return `${instructions}\n\n${role}`
}
