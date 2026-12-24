// Open a chat on demand without starting a child; failed journal opens retain a Retry tab.

import { agentSessionRefusalError } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import { journalOpenRefusal } from '../../agent-session-journal/replay/journal-open-failure'
import type { StructuredAgentSessionReveal } from './structured-agent-session-host-types'
import type { AgentSessionRecordStore } from '../../../runtime/agent-session/records/agent-session-record-store'

/** A merged chat keeps its journal. Only chats that quit also stop accepting work. */
export type AgentChatAccessDeps = {
  agentChats?: {
    retired: (sessionId: string) => boolean
    inputHeld?: (sessionId: string) => boolean
    protectsHistory: (sessionId: string) => boolean
    protectedThrough: (sessionId: string) => number | null
    mailDestination: (sessionId: string) => string
  }
}

export async function revealStructuredAgentSession(
  deps: AgentChatAccessDeps & { store: Pick<AgentSessionRecordStore, 'getConversation'> },
  sessionId: string,
  openConversation: (sessionId: string) => Promise<unknown>
): Promise<StructuredAgentSessionReveal> {
  const record = deps.store.getConversation(sessionId)
  if (!record || deps.agentChats?.retired(sessionId)) {
    throw agentSessionRefusalError('agent_session_identity_required', { reason: 'recordMissing' })
  }
  // Reveal grants no ownership, so contested/reconciling leases must remain inspectable.
  const openRefusal = await openConversation(sessionId).then(
    () => null,
    (error: unknown) => journalOpenRefusal(error)
  )
  return {
    sessionId,
    // Record-authoritative workspace prevents caller-directed tab publication.
    workspaceId: record.location.workspaceId,
    agent: record.provider,
    readable: openRefusal === null,
    ...(openRefusal ? { openRefusal } : {})
  }
}
