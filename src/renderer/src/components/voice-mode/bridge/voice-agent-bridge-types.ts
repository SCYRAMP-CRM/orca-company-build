// What the session core sees of one chat. Everything that leaves through here is redacted.
import type {
  VoiceAction,
  VoiceActionResult,
  VoiceAgentEvent,
  VoiceAgentWork,
  VoiceChatContext,
  VoicePendingRequest
} from '../contracts'

/** The fixed spoken receipt a successful chat-changing action earns (shared brief 3.4 rule 11). */
export type VoiceReceiptKind =
  | 'sent'
  | 'queued'
  | 'unconfirmed'
  | 'allowed'
  | 'denied'
  | 'answered'
  | 'stopped'

export type VoiceBridgeActionResult =
  | { ok: true; text: string; receipt?: VoiceReceiptKind }
  | Extract<VoiceActionResult, { ok: false }>

export type VoiceBridgeEvent = {
  event: VoiceAgentEvent
  /** A `turn-finished` that reports work this voice session sent to the agent. */
  ownWork: boolean
}

export type VoiceBridgeConnection = 'ok' | 'lost'

/** `presented` is always false here: only the core's ledger knows. `speakLang` is the core's. */
export type VoiceBridgeContext = Omit<VoiceChatContext, 'speakLang'>

export type VoiceAgentBridge = {
  /** Takes the read owner and both feeds; reports a request already pending. */
  open(): void
  /** Releases everything `open()` took. Idempotent. */
  dispose(): void
  context(options?: { since?: number }): VoiceBridgeContext
  /** Briefly wait for this chat's host-reported worker state before a model reply. */
  refreshWork(): Promise<void>
  /** The request pending right now, re-read from the chat's current state. */
  pending(): VoicePendingRequest | null
  /** The chat still waits for the host to confirm an earlier answer. */
  awaitingRequestsAuthority(): boolean
  agentWork(): VoiceAgentWork
  /** Checks the chat right now (owner and status feed); fires the gone listeners once. */
  isGone(): boolean
  subscribeEvents(listener: (event: VoiceBridgeEvent) => void): () => void
  subscribeGone(listener: () => void): () => void
  /** The chat's fence or epoch changed: the presented ledger must be cleared. */
  subscribeReset(listener: () => void): () => void
  subscribeAgentWork(listener: () => void): () => void
  subscribeConnection(listener: (state: VoiceBridgeConnection) => void): () => void
  /** `body` is already the core's full message text. */
  send(body: string, delivery: 'queue' | 'steer'): Promise<VoiceBridgeActionResult>
  interrupt(): Promise<VoiceBridgeActionResult>
  answerApproval(input: {
    requestId: string
    revision: number
    decision: 'allow' | 'deny'
    /** The user's verbatim words; sent only where the item takes a reason. */
    denyReason: string
  }): Promise<VoiceBridgeActionResult>
  answerQuestion(input: {
    requestId: string
    revision: number
    answers: Extract<VoiceAction, { type: 'answer_question' }>['answers']
  }): Promise<VoiceBridgeActionResult>
  readChat(what: Extract<VoiceAction, { type: 'read_chat' }>): Promise<VoiceBridgeActionResult>
  /** Called on every session tick: liveness and edge waits. */
  tick(nowMs: number): void
  /** The page became visible again: reconcile from the status snapshot. */
  reconcile(): void
}
