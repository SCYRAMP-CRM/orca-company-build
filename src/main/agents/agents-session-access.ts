import type { AgentSessionScope } from '../bots/bot-satellite-sessions'
import { botSatelliteOwner } from '../../shared/bots/bot-homes'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  readAgentSessionRecordStore,
  resolveLineageRunningSession
} from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  captureStructuredSessionSurface,
  retireCapturedStructuredSessionSurface
} from '../runtime/agent-session/lifecycle/structured-agent-session-close'
import { agentChatHeld, currentAgents } from './agents-host'
import { AgentsError } from './agents-error'

export function agentChatAccess(runtime: OrcaRuntimeService) {
  return {
    retired: (id: string) =>
      agentChatHeld(runtime, id, true) ||
      (currentAgents(runtime, true)?.isRetiredChat(id) ?? false),
    inputHeld: (id: string) => agentChatHeld(runtime, id),
    protectsHistory: (id: string) =>
      agentChatHeld(runtime, id) ||
      (currentAgents(runtime, true)?.protectsChatHistory(id) ?? false),
    protectedThrough: (id: string) =>
      agentChatHeld(runtime, id)
        ? Number.MAX_SAFE_INTEGER
        : (currentAgents(runtime, true)?.protectedThrough(id) ?? null),
    mailDestination: (id: string) => currentAgents(runtime, true)?.redirectedChatId(id) ?? id
  }
}

/** Retire only the tabs. The journal remains readable through the authorized merge history. */
export async function hideRetiredChatTabs(
  runtime: OrcaRuntimeService,
  chatIds: readonly string[]
): Promise<void> {
  const host = getStructuredAgentSessionHost()
  if (!host) {
    return
  }
  for (const chatId of chatIds) {
    try {
      if (!currentAgents(runtime, true)?.isRetiredChat(chatId)) {
        continue
      }
      const current = resolveLineageRunningSession(readAgentSessionRecordStore(), chatId)
      if (current.kind !== 'here') {
        continue
      }
      const { lineage } = current
      for (const sessionId of lineage) {
        const surface = captureStructuredSessionSurface(host, sessionId, runtime)
        await runtime.closeChatTabs({ people: runtime.chatTabPeople(sessionId), sessionId })
        await retireCapturedStructuredSessionSurface(host, sessionId, surface, runtime)
        // The ordinary idle sweep asks the provider again and leaves any new work alone.
        await host.releaseIdleSession(sessionId, true)
      }
    } catch (error) {
      host.deps.logger.warn('Hiding a merged chat tab failed', {
        scope: 'merge-hide',
        sessionId: chatId,
        error
      })
    }
  }
}

/** Check restored native tabs and queued sends against the same current link as agents.chat. */
export function agentSessionScope(
  runtime: OrcaRuntimeService,
  sessionId: string,
  workspace?: string
): AgentSessionScope | null {
  if (agentChatHeld(runtime, sessionId)) {
    throw new AgentsError('unavailable', 'This chat is busy. Try again shortly.')
  }
  const key = workspace ?? readAgentSessionRecordStore()?.getRecord(sessionId)?.location.workspaceId
  if (!key?.startsWith('folder:')) {
    return null
  }
  const owner = botSatelliteOwner(key)
  if (!owner) {
    return null
  }
  // Earlier releases put some main Floor chats in Home. Never lock out the Home's other sessions.
  const home = runtime.bots.list().find((bot) => bot.id === owner)
  const service = currentAgents(runtime)
  if (!service) {
    throw new AgentsError('unavailable', 'Chat permissions are unavailable.')
  }
  if (service.isRetiredChat(sessionId)) {
    throw new AgentsError(
      'not_found',
      'This chat was merged. Read its history in the destination chat.'
    )
  }
  if (
    home &&
    folderWorkspaceKey(home.folderWorkspaceId) === key &&
    !service.isSatelliteChat(sessionId, owner)
  ) {
    return null
  }
  const scope = service.resolveChatScope(sessionId, owner, key)
  if (!scope) {
    throw new AgentsError('not_found', 'This agent chat is no longer available.')
  }
  return { ...scope, workspaceId: key }
}

/** A slash menu has the workspace selector but no session id. It must never inherit a different Floor's skills. */
export function agentWorkspaceScope(
  runtime: OrcaRuntimeService,
  workspaceId: string
): AgentSessionScope | null {
  const reader = readAgentSessionRecordStore()
  const record = reader?.listRecordsInWorkspace?.(workspaceId)?.[0]
  if (!record) {
    return null
  }
  return agentSessionScope(runtime, record.sessionId, workspaceId)
}
