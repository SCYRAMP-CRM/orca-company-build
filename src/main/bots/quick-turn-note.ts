import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { agentsServiceFor, hasAgentsService, refreshAgentAccess } from '../agents/agents-host'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { BotTurnNote } from './bot-active-work'

// This hook runs on the provider's copy of a turn. Never append the note to the journal body.
export async function quickTurnNote(
  runtime: OrcaRuntimeService,
  sessionId: string,
  instanceId: string,
  message: Partial<AgentJournalMessageItem> | undefined,
  messageId: string
): Promise<BotTurnNote | null | undefined> {
  if (!hasAgentsService(runtime)) {
    return undefined
  }
  const host = await agentsServiceFor(runtime)
  const typed = message?.typedBy
  const actor =
    typed?.by === 'device'
      ? host.current().actorOfDevice(typed.deviceId)
      : typed?.by === 'host'
        ? host.current().ownerActor()
        : null
  const block = message?.blocks?.length === 1 ? message.blocks[0] : null
  const text =
    message?.role === 'user' &&
    !message.automationRun &&
    !message.command &&
    !message.from &&
    !message.origin &&
    block?.type === 'text'
      ? block.text
      : undefined
  const note = await host.remote.quickProviderNote(actor, {
    sessionId,
    instanceId,
    messageId,
    text
  })
  if (note === undefined) {
    return undefined
  }
  if (!actor || !note) {
    return null
  }
  if (actor.deviceId) {
    await refreshAgentAccess(host, actor.deviceId)
  }
  if (!host.current().acceptsSend(actor, sessionId)) {
    return null
  }
  return {
    get text() {
      return host.current().acceptsSend(actor, sessionId) ? note : ''
    },
    given: () => {}
  }
}
