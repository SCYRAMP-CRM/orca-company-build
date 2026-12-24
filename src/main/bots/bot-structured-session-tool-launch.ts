import type { Bot } from '../../shared/bot-types'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import type { BoundedMap } from '../../shared/collections/bounded-map'
import type { StructuredAgentSessionRuntimeDeps } from '../runtime/agent-session/installation/structured-agent-session-runtime-contract'
import {
  type createSessionLaunchedToolsStore,
  sessionMcpLaunchTools
} from '../mcp-servers/session-mcp-launch'
import { SessionMcpTools } from '../mcp-servers/session-mcp-tools'
import { botHomeFolder } from './bot-home'
import { getBotMcpWorkspaceKey } from './bot-project-session-context'
import type { BotFloorRuntimeEnvStore } from './bot-project-runtime-env'

export type WorkerControlOwner =
  | { kind: 'bot'; botId: string }
  | { kind: 'owner' | 'unknown' }
  | null

export function createBotSessionToolLauncher(deps: {
  homeBot: (record: AgentSessionRecord) => Bot | null
  botById: (botId: string) => Bot | undefined
  workerControlOwner?: (sessionId: string) => WorkerControlOwner
  scrubToolSecrets?: (bot: Bot) => Promise<void>
  store: () => BotFloorRuntimeEnvStore
  launchedTools: ReturnType<typeof createSessionLaunchedToolsStore>
  launchedBotIds: Pick<BoundedMap<string, string>, 'set' | 'delete'>
}): NonNullable<StructuredAgentSessionRuntimeDeps['resolveSessionToolServers']> {
  return async (record, launchDirectory, relays, spawnToken) => {
    const homeBot = deps.homeBot(record)
    const worker = homeBot ? null : (deps.workerControlOwner?.(record.sessionId) ?? null)
    const workerBot = worker?.kind === 'bot' ? (deps.botById(worker.botId) ?? null) : null
    if (worker?.kind === 'unknown' || (worker?.kind === 'bot' && !workerBot)) {
      deps.launchedTools.set(record.sessionId, null)
      deps.launchedBotIds.delete(record.sessionId)
      return SessionMcpTools.none
    }
    const bot = homeBot ?? workerBot
    if (workerBot) {
      await deps.scrubToolSecrets?.(workerBot)
    }
    const { tools, launched } = await sessionMcpLaunchTools(bot, record, launchDirectory, {
      relays,
      ...(spawnToken ? { spawnToken } : {}),
      // Read again at use: a home chat's bot is the one as this Floor scopes it.
      isHostMcpEnabled: () =>
        (workerBot ? deps.botById(workerBot.id) : deps.homeBot(record))?.hostMcpServers === true,
      ...(workerBot ? { botToolsFolder: botHomeFolder(workerBot) } : {}),
      ...(bot ? { workspaceKey: getBotMcpWorkspaceKey(bot, deps.store()) } : {})
    })
    deps.launchedTools.set(record.sessionId, launched)
    if (launched && bot) {
      deps.launchedBotIds.set(record.sessionId, bot.id)
    } else {
      deps.launchedBotIds.delete(record.sessionId)
    }
    return tools
  }
}
