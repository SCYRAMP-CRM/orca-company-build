import { readBots, refreshBots, subscribeToBotCatalog } from '@/lib/bot-catalog'
import { openBotChat } from '@/lib/bot-home-open'
import { botTarget } from '@/lib/bot-hosts'
import { readLiveBotHostIds } from '@/lib/bot-catalog-snapshot'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { structuredAgentSessionTabId } from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import {
  discoverLeadBot,
  sameFleetBot,
  type FleetBotRef
} from '../../../../../shared/bots/bot-fleet-routing'
import type { VoiceChatRef } from '../contracts'
import type { Bot } from '../../../../../shared/bot-types'
import { readAuthorizedFleetStatus } from '../bridge/voice-fleet-status'
import { readAuthorizedFleetRecipients } from '../bridge/voice-fleet-recipients'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { canonicalExecutionHostId } from '../../../../../shared/execution-host/execution-host'

const LEAD_KEY = 'orca.voiceMode.fleet.lead.v1'

export function readLeadBotRef(): FleetBotRef | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(LEAD_KEY) ?? 'null')
    if (
      value &&
      typeof value === 'object' &&
      'hostId' in value &&
      'id' in value &&
      typeof value.hostId === 'string' &&
      typeof value.id === 'string'
    ) {
      const hostId = canonicalExecutionHostId(value.hostId)
      return hostId ? { hostId, id: value.id } : null
    }
  } catch {
    /* Unset or unavailable storage. */
  }
  return null
}

export function leadFleetBot(bots: readonly Bot[] = readBots()): Bot | null {
  const found = discoverLeadBot(bots, readLeadBotRef())
  return found ? (bots.find((bot) => sameFleetBot(bot, found)) ?? null) : null
}

function rememberLeadBot(bots: readonly Bot[] = readBots()): Bot | null {
  const lead = leadFleetBot(bots)
  if (lead && !sameFleetBot(lead, readLeadBotRef())) {
    try {
      localStorage.setItem(LEAD_KEY, JSON.stringify({ hostId: lead.hostId, id: lead.id }))
    } catch {
      /* Storage is optional. */
    }
  }
  return lead
}

/** Capture a newly accepted Lead Bot's stable ID as soon as the real catalog lists it. */
export function watchVoiceFleetLead(): () => void {
  const changed = (): void => {
    rememberLeadBot()
  }
  const stop = subscribeToBotCatalog(changed)
  changed()
  return stop
}

export function fleetChatRef(bot: Bot, sessionId: string): VoiceChatRef {
  return {
    sessionId,
    target: botTarget(bot),
    agent: bot.chatAgent ?? bot.agent,
    worktreeId: folderWorkspaceKey(bot.folderWorkspaceId),
    tabId: structuredAgentSessionTabId(sessionId),
    bot: { hostId: bot.hostId, id: bot.id }
  }
}

export function botForVoiceChat(chat: VoiceChatRef): Bot | null {
  const hostId = getRuntimeTargetHostId(chat.target)
  return (
    readBots().find(
      (bot) =>
        bot.hostId === hostId && folderWorkspaceKey(bot.folderWorkspaceId) === chat.worktreeId
    ) ?? null
  )
}

export const realVoiceFleet = {
  list: readBots,
  refresh: refreshBots,
  lead: () => rememberLeadBot(),
  status: readAuthorizedFleetStatus,
  recipients: readAuthorizedFleetRecipients,
  currentChat(ref: FleetBotRef): VoiceChatRef | null {
    const bot = readBots().find((entry) => sameFleetBot(entry, ref))
    return bot?.chatSessionId && !bot.paused && readLiveBotHostIds().includes(bot.hostId)
      ? fleetChatRef(bot, bot.chatSessionId)
      : null
  },
  initialChat(chat: VoiceChatRef): VoiceChatRef {
    if (chat.bot) {
      return chat
    }
    const bots = readBots()
    const current = botForVoiceChat(chat)
    const lead = current && rememberLeadBot(bots)
    return lead?.chatSessionId && !lead.paused && readLiveBotHostIds().includes(lead.hostId)
      ? fleetChatRef(lead, lead.chatSessionId)
      : chat
  },
  async open(ref: FleetBotRef): Promise<VoiceChatRef | null> {
    await refreshBots()
    const bot = readBots().find((entry) => sameFleetBot(entry, ref))
    if (!bot || bot.paused || !readLiveBotHostIds().includes(bot.hostId)) {
      return null
    }
    const sessionId = bot.chatSessionId ?? (await openBotChat(bot))
    return fleetChatRef(bot, sessionId)
  }
}
