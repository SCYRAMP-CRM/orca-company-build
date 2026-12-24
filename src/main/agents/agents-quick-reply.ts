import type { AgentQuickStatus } from '../../shared/agents/agents-contract'
import { structuredAgentSessionSendTurn } from '../../shared/structured-agent-session-send-turn'
import { agentSessionSendBodyFingerprint } from '../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { structuredAgentSessionTurnReply } from '../../shared/agent-session/requests/structured-agent-session-turn-reply'
import { readAgentJournalTurnOutcome } from '../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import { observeStructuredSend } from '../native-chat/agent-session-wire/delivery/structured-agent-session-send-observation'
import { botMessageBody, requireStructuredHost } from '../bots/bot-chat-session'
import { createChatOrcaSessionIdResolver } from '../runtime/orchestration/addressing/session-lineage/canonical-orca-session-id'
import { readAgentSessionRecordStore } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { AgentsPorts } from './agents-ports'

type QuickRead = Parameters<NonNullable<AgentsPorts['chats']['quickReply']>>[0]
function failed(message: string): AgentQuickStatus {
  return { status: 'failed', message }
}

/** Resolve the exact submitted turn. Never use the latest answer from a shared chat. */
export async function readQuickReply(
  runtime: OrcaRuntimeService,
  input: QuickRead
): Promise<AgentQuickStatus> {
  const host = await requireStructuredHost(runtime)
  const records = readAgentSessionRecordStore()
  const sessionId = input.throughSessionId
  if (
    !records?.getRecord(sessionId) ||
    createChatOrcaSessionIdResolver(records)(sessionId) !== input.chatId
  ) {
    return failed('This chat is no longer available.')
  }
  const send = {
    sessionId,
    clientMessageId: input.messageId,
    fingerprint: agentSessionSendBodyFingerprint(sessionId, botMessageBody(input.sentText))
  }
  const observed = await observeStructuredSend(host, send, { withoutToolOutput: true })
  const placed = structuredAgentSessionSendTurn(observed.journal, send)
  if (
    placed.kind === 'pending' ||
    (placed.kind === 'unsent' && observed.card?.state === 'waiting')
  ) {
    return { status: 'pending' }
  }
  if (placed.kind !== 'turn') {
    return failed('This request has no separate answer. Check its assigned chat.')
  }
  const row = observed.journal.items.find((item) => item.itemId === placed.itemId)
  if (!row || row.sequence <= input.afterSequence) {
    return failed('Could not verify which turn answered this request.')
  }
  if (placed.turn.state === 'running') {
    return { status: 'pending' }
  }
  if (readAgentJournalTurnOutcome(placed.turn) !== 'success') {
    return failed('The assigned chat did not finish this request.')
  }
  if (await observed.asking(placed.itemId)) {
    return { status: 'pending' }
  }
  const result = structuredAgentSessionTurnReply(observed.journal.items, placed.itemId)
  const text = (result?.botProse || result?.prose || '').trim()
  if (!text) {
    return failed('The assigned chat finished without a text reply.')
  }
  return {
    status: 'complete',
    reply: { id: placed.itemId, role: 'assistant', text, createdAt: row.observedAt }
  }
}
