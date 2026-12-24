// The bridge's seam to the app: the real ports read the chat's read owner and host feeds and write
// through the chat RPC; tests pass fakes.
import type { StructuredAgentSessionState } from '../../../../../shared/agent-session/view/live-read/structured-agent-session-reducer'
import type {
  AgentSessionPromptResult,
  AgentSessionStatusSummary
} from '../../../../../shared/agent-session/agent-session-wire'
import type { AgentSessionAttentionEdge } from '../../../../../shared/agent-session/view/agent-session-attention'
import type { AgentSessionConversationOutline } from '../../../../../shared/agent-session/view/messages/agent-session-conversation-outline'
import type { AgentSessionWriteFailure } from '../../../../../shared/agent-session/failures/agent-session-write-failure'
import type { StructuredPromptItem } from '../../../../../shared/agent-session/view/structured-agent-session-message-projection'
import type { AgentSessionPromptResponse } from '../../../../../shared/agent-session/requests/prompts/agent-session-question-answer'
import type { ChatWriteOutcome } from './chat-write'
import type { OrchestrationSessionWorkersResult } from '../../../../../shared/orchestration-session-workers'

export type VoiceClock = {
  now(): number
  /** One-shot wake-up of at least a second; the decision is made by comparing `now()`. */
  after(ms: number, run: () => void): () => void
}

export type VoiceSendSettlement = {
  outcome: 'recorded' | 'returned' | 'unconfirmed' | 'dropped'
  disposition?: 'queued' | 'dispatched'
}

export type VoiceBridgeListeners = {
  state(): void
  /** This chat's status summary changed. */
  status(): void
  /** Any status frame of the host arrived (liveness). */
  anyStatus(): void
  edge(edge: AgentSessionAttentionEdge): void
  /** The app store changed (tab closed, owner retired). */
  appStore(): void
}

export type VoiceBridgeSources = {
  /** Exactly one retain, activate and subscribe of the read owner, plus one activation of each host
   *  feed. Returns the release of all of them. */
  open(listeners: VoiceBridgeListeners): () => void
  state(): StructuredAgentSessionState
  status(): AgentSessionStatusSummary | undefined
  /** The registry still maps this chat to the owner `open()` holds, and its tab is still open. */
  chatStillThere(): boolean
  readOutline(): Promise<AgentSessionConversationOutline | null>
  readWorkers(): Promise<OrchestrationSessionWorkersResult>
  /** Whether a mid-turn steer cancels the running turn (agent options, else the host's registry). */
  readSteerInterrupts(): Promise<boolean>
  /** `agentSession.currentRequests` answered within the timeout. */
  probe(timeoutMs: number): Promise<boolean>
  noteFence(fence: number): void
}

export type VoiceBridgeWrites = {
  /** Null while the chat holds sends (a clear in progress). */
  send(input: { text: string; delivery?: 'queue-if-active' }): {
    settlement: Promise<VoiceSendSettlement>
  } | null
  stopSends(): void
  supportsQueue(): Promise<boolean>
  supportsConversationStop(): Promise<boolean>
  write<T>(
    fence: number,
    method: string,
    fingerprintMethod: string,
    fields: Record<string, unknown>
  ): Promise<ChatWriteOutcome<T>>
  respond(
    item: StructuredPromptItem,
    response: AgentSessionPromptResponse,
    fence: number
  ): Promise<{ value: AgentSessionPromptResult | null; failure: AgentSessionWriteFailure | null }>
}
