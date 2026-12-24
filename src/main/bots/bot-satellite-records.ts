// A bot's chat records are its Home's and those of its own Floor-scoped workspaces (an Agents Floor chat has one each).
import type { AgentSessionConversationView } from '../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import type { Bot } from '../../shared/bot-types'
import { botSatelliteWorkspaces } from '../../shared/bots/bot-homes'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import type { AgentSessionRecordReader } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import type { BotHomeRecords } from './bot-home-records'

export function botRecordsWithSatellites(
  records: Pick<BotHomeRecords, 'recordsIn'>,
  bot: Pick<Bot, 'id' | 'folderWorkspaceId'>,
  reader: AgentSessionRecordReader | null
): AgentSessionConversationView[] {
  return [
    ...new Map(
      [folderWorkspaceKey(bot.folderWorkspaceId), ...botSatelliteWorkspaces(bot.id)]
        .flatMap((workspace) => records.recordsIn(workspace, reader))
        .map((record) => [record.sessionId, record] as const)
    ).values()
  ]
}

/** Workspace key to bot id, for every Home and every satellite workspace. */
export function botHomeMapWithSatellites(
  bots: readonly Pick<Bot, 'id' | 'folderWorkspaceId'>[]
): Map<string, string> {
  const homes = new Map<string, string>(
    bots.map((bot) => [folderWorkspaceKey(bot.folderWorkspaceId), bot.id] as const)
  )
  for (const bot of bots) {
    for (const workspace of botSatelliteWorkspaces(bot.id)) {
      homes.set(workspace, bot.id)
    }
  }
  return homes
}

/** The bot's chat records as a store lists them: its Home's and its own Floor-scoped workspaces'. */
export function botStoreRecords(
  store: Pick<AgentSessionRecordReader, 'listRecords'> & {
    listRecordsInWorkspace?: (workspaceId: string) => AgentSessionConversationView[]
  },
  bot: Pick<Bot, 'id' | 'folderWorkspaceId'>
): AgentSessionConversationView[] {
  const inWorkspace = store.listRecordsInWorkspace
  if (!inWorkspace) {
    return store.listRecords()
  }
  return [
    ...new Map(
      [folderWorkspaceKey(bot.folderWorkspaceId), ...botSatelliteWorkspaces(bot.id)]
        .flatMap((workspace) => inWorkspace(workspace))
        .map((record) => [record.sessionId, record] as const)
    ).values()
  ]
}

/** The bot's chat tabs: its Home's and those open in its own Floor-scoped workspaces. */
export async function botChatTabs(
  host: {
    chatTabs: (workspaceId: string) => Promise<readonly { sessionId: string; title: string }[]>
  },
  botId: string,
  homeWorkspaceId: string
): Promise<{ sessionId: string; title: string }[]> {
  const lists = await Promise.all(
    [homeWorkspaceId, ...botSatelliteWorkspaces(botId)].map((workspace) =>
      workspace === homeWorkspaceId
        ? host.chatTabs(workspace)
        : host.chatTabs(workspace).catch(() => [])
    )
  )
  return lists.flat()
}
