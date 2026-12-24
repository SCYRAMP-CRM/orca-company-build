// Everything the Subscription brain asks of the Orca host, as one seam the tests replace.
import type { AgentSessionModelOption } from '../../../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type {
  AgentSessionAttachResult,
  AgentSessionHistoryResult,
  AgentSessionMutationResult,
  AgentSessionStatusSummary
} from '../../../../../../shared/agent-session/agent-session-wire'
import type { AgentJournalCursor } from '../../../../../../shared/agent-session/journal/agent-session-journal-identity'
import type { StructuredAgentSessionCreateParams } from '../../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-create'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type {
  VoiceLayerPendingPrompt,
  VoiceLayerReadState,
  VoiceLayerSent
} from './voice-layer-reply-rows'

export type VoiceLayerDeleteOutcome = 'deleted' | 'not-found' | 'refused' | 'unreachable'

export type VoiceLayerHost = {
  supports(target: RuntimeClientTarget, capability: string): Promise<boolean>
  createSupport(
    target: RuntimeClientTarget,
    worktreeId: string,
    agent: 'claude' | 'codex'
  ): Promise<{ supported: boolean; reason?: string }>
  modelCatalog(
    target: RuntimeClientTarget,
    agent: 'claude' | 'codex',
    worktreeId: string
  ): Promise<AgentSessionModelOption[]>
  create(
    target: RuntimeClientTarget,
    params: StructuredAgentSessionCreateParams
  ): Promise<AgentSessionMutationResult<AgentSessionAttachResult>>
  rename(target: RuntimeClientTarget, sessionId: string, name: string): Promise<void>
  /** Sends one user message: a steer (no delivery), or with `queue` held until the running turn
   *  ends. Throws `VoiceFailure` when the host refuses it. */
  send(
    target: RuntimeClientTarget,
    sessionId: string,
    text: string,
    fence: number | null,
    queue: boolean
  ): Promise<VoiceLayerSent>
  readOptions(
    target: RuntimeClientTarget,
    sessionId: string
  ): Promise<{ permissionMode?: string; sessionNeverStarted?: boolean }>
  setPermissionAsk(
    target: RuntimeClientTarget,
    sessionId: string,
    fence: number | null
  ): Promise<void>
  /** Chat Stop: ends the agent process; the next send starts it again. */
  stop(target: RuntimeClientTarget, sessionId: string, fence: number | null): Promise<void>
  rejectPrompt(
    target: RuntimeClientTarget,
    sessionId: string,
    fence: number | null,
    prompt: VoiceLayerPendingPrompt
  ): Promise<void>
  close(target: RuntimeClientTarget, sessionId: string): Promise<void>
  delete(target: RuntimeClientTarget, sessionId: string): Promise<VoiceLayerDeleteOutcome>
  history(
    target: RuntimeClientTarget,
    params: {
      sessionId: string
      direction: 'tail' | 'after'
      cursor?: AgentJournalCursor
      limit: number
    }
  ): Promise<AgentSessionHistoryResult>
  acknowledge(target: RuntimeClientTarget, sessionId: string, cursor: AgentJournalCursor): void
  /** Puts the workspace's selected tab back on the chat voice mode serves. */
  restoreSelection(
    target: RuntimeClientTarget,
    worktreeId: string,
    chatSessionId: string
  ): Promise<void>
  statusSummary(
    target: RuntimeClientTarget,
    sessionId: string
  ): AgentSessionStatusSummary | undefined
}

/** One auxiliary session's journal as this brain reads it. */
export type VoiceLayerReader = {
  state(): VoiceLayerReadState & { fence: number | null; cursor: AgentJournalCursor | null }
  version(): number
  /** Resolves once `version()` moved past `seen`, the signal aborted or `stop()` ran. */
  changedSince(seen: number, signal?: AbortSignal): Promise<void>
  /** Whether replies stream (live text); false means they arrive whole when the turn ends. */
  liveText(): Promise<boolean>
  /** Wakes every waiter (used when the session disappears). */
  wake(): void
  stop(): void
}

/** Watches the auxiliary session's record and tab; `gone()` turns true once either disappears. */
export type VoiceLayerPresence = {
  gone(): boolean
  stop(): void
}
