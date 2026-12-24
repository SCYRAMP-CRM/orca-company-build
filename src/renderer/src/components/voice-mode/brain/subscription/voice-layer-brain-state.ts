// What one Subscription brain remembers between turns, and what it records for measurements.
import { createVoiceLayerActionToken, voiceLayerActionMarker } from './voice-layer-action-lines'

export type VoiceLayerDiagnostics = {
  auxSessionId: string | null
  modelRequested: string | null
  effortRequested: string | null
  /** The model the host reports the session ran (`summary.model`). */
  modelRan: string | null
  /** False: the host lacks live text and replies arrived whole at the end of each turn. */
  liveText: boolean | null
  poisonedTurns: number
  poisonReasons: string[]
  /** Action lines dropped: after an abort, in a poisoned turn, or unreadable. */
  droppedActions: number
  ignoredLines: number
  /** Milliseconds from `open()` to the session's creation and to the primer's settled reply. */
  createdMs: number | null
  primedMs: number | null
  closeOutcome: string | null
}

export type VoiceLayerBrainState = {
  token: string
  /** The chat revision the auxiliary session has seen. */
  lastRevision: number | null
  lastLang: string | null
  /** What the user heard of the last reply, to state in the next message. */
  heard: string | null
  /** The last exchange was aborted before its auxiliary turn ended, so the next may join it. */
  replyMayBeRunning: boolean
  diagnostics: VoiceLayerDiagnostics
}

export function createVoiceLayerBrainState(): VoiceLayerBrainState {
  return {
    token: createVoiceLayerActionToken(),
    lastRevision: null,
    lastLang: null,
    heard: null,
    replyMayBeRunning: false,
    diagnostics: {
      auxSessionId: null,
      modelRequested: null,
      effortRequested: null,
      modelRan: null,
      liveText: null,
      poisonedTurns: 0,
      poisonReasons: [],
      droppedActions: 0,
      ignoredLines: 0,
      createdMs: null,
      primedMs: null,
      closeOutcome: null
    }
  }
}

export function currentMarker(state: VoiceLayerBrainState): string {
  return voiceLayerActionMarker(state.token)
}

/** Builds a message; when the token leaked into its text, makes a new one and announces it first. */
export function composeWithFreshMarker(
  state: VoiceLayerBrainState,
  build: (newMarker: string | null) => string
): string {
  const text = build(null)
  if (!text.includes(state.token)) {
    return text
  }
  state.token = createVoiceLayerActionToken()
  return build(currentMarker(state))
}
