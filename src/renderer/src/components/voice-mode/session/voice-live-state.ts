// The state of one live voice session, shared by the turn-loop modules. Each module installs its
// operations on `live.ops`, so they call each other without importing each other.
import type {
  VoiceActionRefusal,
  VoiceAgentNews,
  VoiceBrain,
  VoiceBrainInput,
  VoiceChatRef,
  VoiceError,
  VoiceLayerId,
  VoiceModeSettings,
  VoicePendingRequest
} from '../contracts'
import type {
  MicMonitor,
  SttEngine,
  SttSession,
  TtsEngine,
  TtsSpeaker,
  VoiceCuePlayer
} from '../contracts-speech'
import type { VoiceAgentBridge, VoiceReceiptKind } from '../bridge/voice-agent-bridge-types'
import type { VoiceCoreDeps } from './voice-core-deps'
import type { VoiceSnapshotStore } from './voice-snapshot-store'
import type { EchoGuard } from './echo-guard'
import type { PresentedLedger } from './voice-presented-ledger'
import type { VoiceFailureStreak } from './voice-failure-policy'
import type { SpeechSanitiser } from './speech-sanitiser'
import type { SentenceChunker } from './sentence-chunker'

export type VoiceUtterance = {
  text: string
  startedAtMs: number
  speechEndedAtMs: number
  /** The speech cut into the assistant's speech. */
  cutIn: boolean
  replacesAbortedTurn: boolean
  echoTrimmed?: boolean
  /** Speech onsets at or before this time belong to this utterance (its own start, or the sound
   *  that aborted the turn it re-sends): only a later one means the user speaks again (3.4 rule 4,
   *  review MAJ-4 and MAJ-6). */
  onsetsKnownAtMs: number
  /** Set on every utterance from the recogniser's final text (never on a provisional draft). */
  final?: true
}

export type VoiceTurn = {
  id: number
  cause: 'user' | 'agent-event'
  input: VoiceBrainInput
  utterance: VoiceUtterance | null
  /** News this turn reports; `ownWork` marks a result owed to this session (3.3). */
  news: { finished: QueuedNews | null; error: VoiceAgentNews | null }
  abort: AbortController
  calledAtMs: number
  firstEventAtMs: number | null
  firstTextAtMs: number | null
  firstAudioAtMs: number | null
  brainDone: boolean
  cancelled: boolean
  /** "Hey Ryan" and Done: a new "Hey Ryan" stopped this turn's reply audio. Nothing more of it is
   *  spoken, but the request it carries still completes (its actions are not abandoned). */
  silenced: boolean
  heard: string | null
  sanitiser: SpeechSanitiser
  chunker: SentenceChunker
  spoken: string[]
  spokenSentences: number
  spokenChars: number
  capped: boolean
  sends: number
  answers: number
  interrupts: number
  chatChangingRan: boolean
  /** Set by `act` on a successful chat-changing action; cleared when the brain speaks after it. */
  receipt: VoiceReceiptKind | null
  /** Set by `act` on a refusal; cleared when the brain speaks after it. */
  refusal: VoiceActionRefusal | null
  awaitingContinuation: boolean
  endAfterDrain: boolean
}

export type QueuedNews = {
  event: Extract<VoiceAgentNews, { type: 'turn-finished' }>
  ownWork: boolean
  retried: boolean
}

export type VoiceUnit =
  | { kind: 'brain'; turn: VoiceTurn }
  | {
      kind: 'readout'
      request: VoicePendingRequest
      played: boolean
      short: boolean
      cut: boolean
    }
  | {
      kind: 'line'
      text: string
      afterward: (() => void) | null
      heard: (() => void) | null
      cut: boolean
    }

export type VoiceResources = {
  cue: VoiceCuePlayer | null
  monitor: MicMonitor | null
  monitorRunning: boolean
  ttsEngine: TtsEngine
  sttEngine: SttEngine
  speaker: TtsSpeaker | null
  speakerGeneration: number
  stt: SttSession | null
  sttGeneration: number
  brain: VoiceBrain | null
  brainLayer: VoiceLayerId
  brainReady: boolean
  /** A new brain opening beside the session (shared brief 3.1 rule 8). */
  nextBrain: { brain: VoiceBrain; layer: VoiceLayerId; ready: boolean } | null
  bridge: VoiceAgentBridge | null
  releaseLock: (() => void) | null
  releaseWake: (() => void) | null
  disposers: (() => void)[]
}

export type VoiceLoopState = {
  pressAtMs: number
  sessionStartAtMs: number
  listeningOnce: boolean
  speakLang: string
  settings: VoiceModeSettings
  sttSpeechStartAtMs: number | null
  sttReportedSound: boolean
  hearingFromMonitorAtMs: number | null
  monitorRunStartMs: number | null
  lastSpeechOnsetMs: number
  lastUserSpeechEndMs: number
  lastUtteranceAtMs: number
  /** When the agent last became idle with nothing waiting, or the session last finished saying
   *  something: the idle end counts from the later of this and the last utterance (MAJ-13). */
  idleSinceMs: number
  wasIdle: boolean
  utteranceCutIn: boolean
  pending: VoiceUtterance | null
  held: { utterance: VoiceUtterance; heldAtMs: number } | null
  aborted: { utterance: VoiceUtterance; abortedAtMs: number; sttReported: boolean } | null
  unit: VoiceUnit | null
  turnSeq: number
  turnsRun: number
  audible: boolean
  playbackCount: number
  playbackStartAtMs: number
  lastPlaybackEndMs: number
  playedSinceIdle: string[]
  gated: boolean
  ungateAtMs: number | null
  lastUngateOrResumeMs: number
  /** The user may be talking over the reply: since when, and whether playback was paused for it
   *  (engines that cannot pause keep playing until the interruption is confirmed). */
  barge: { pausedAtMs: number; paused: boolean; resumedAtMs: number | null } | null
  /** The sentences said for the current brain reply, in order (for the sentence cursor). */
  replyPieces: { turn: VoiceTurn; pieces: string[] } | null
  /** The last reply, for "go on": its sentences, the first one not fully heard (null when it was
   *  heard to the end) and whether the user's speech cut it. Dropped by a new request, stop, a
   *  real transfer (ops.clearPlaybackResume) and the end of the session. */
  replay: { pieces: string[]; interrupted: number | null; cutBySpeech: boolean } | null
  lastCueAtMs: number
  listenRequest?: {
    words: string[]
    lastAtMs: number
    unclear: boolean
    /** A partial opened it over the reply; the same utterance's final words still hold the cue. */
    cueInFinal?: boolean
  } | null
  working: { count: number; nextAtMs: number } | null
  queue: {
    finished: QueuedNews | null
    error: VoiceAgentNews | null
    request: VoicePendingRequest | null
  }
  owedRetry: QueuedNews | null
  ignoreCancelledUntilMs: number
  lastReadout: {
    requestId: string
    revision: number
    finishedAtMs: number
    repeated: boolean
  } | null
  waiters: { atMs: number; resolve: () => void }[]
  echoDrops: number
  forcedButton: boolean
  saidHearMyself: boolean
  endingSoonFor: number | null
  ending: boolean
  connectionLost: boolean
  saidLostConnection: boolean
  dictationHold: boolean
  muted: boolean
  reopen: { tts: boolean; stt: boolean }
  brainChangeWanted: boolean
  fleetGeneration: number
  afterTransferNoReplay: boolean
  statusGeneration: number
}

export type VoiceLiveOps = {
  tick(): void
  refreshPhase(): void
  startUserTurn(utterance: VoiceUtterance): void
  startNewsTurn(news: { finished: QueuedNews | null; error: VoiceAgentNews | null }): void
  /** The current unit's speech drained, or the unit ended: back to listening and what is next. */
  completeUnit(): void
  /** Cut the current unit by speech, button or key. */
  cutUnit(by: { kind: 'speech' | 'button' }): void
  /** Forget the paused reply ("go on" then has nothing to resume): after a real bot transfer. */
  clearPlaybackResume(): void
  speakLine(text: string, then?: () => void, heard?: () => void): void
  say(text: string): void
  dispatch(): void
  failTurn(turn: VoiceTurn, error: VoiceError): void
  fatal(error: VoiceError): void
  end(reason: 'user' | 'moved' | 'idle' | 'max-duration' | 'page-hidden'): void
  cue(cue: Parameters<VoiceCuePlayer['play']>[0]): void
  waitUntil(atMs: number, signal: AbortSignal): Promise<void>
}

export type VoiceLive = {
  deps: VoiceCoreDeps
  chat: VoiceChatRef
  callId: string | null
  resumedFromHistory: boolean
  resumedAtMs: number
  store: VoiceSnapshotStore
  res: VoiceResources
  s: VoiceLoopState
  echo: EchoGuard
  ledger: PresentedLedger
  streak: VoiceFailureStreak
  ops: VoiceLiveOps
  ended: boolean
}

export function now(live: VoiceLive): number {
  return live.deps.clock.now()
}

export function setGate(live: VoiceLive, gated: boolean): void {
  if (live.s.gated === gated) {
    return
  }
  live.s.gated = gated
  live.s.ungateAtMs = null
  if (!gated) {
    live.s.lastUngateOrResumeMs = now(live)
  }
  live.res.stt?.gate(gated)
}

export function currentTurn(live: VoiceLive): VoiceTurn | null {
  return live.s.unit?.kind === 'brain' ? live.s.unit.turn : null
}

export function interruptByOf(live: VoiceLive): 'voice' | 'button' {
  const { res, s } = live
  return res.monitor !== null &&
    !s.forcedButton &&
    (s.settings.headphones || res.ttsEngine.echoCancellable || speakerEchoCancelled(live))
    ? 'voice'
    : 'button'
}

/** On speakers, the browser's echo cancellation on the capture is what lets the user talk over a
 *  reply; whatever it leaves is recognised against the playing text (echo-guard). */
function speakerEchoCancelled(live: VoiceLive): boolean {
  return live.res.monitor?.echoCancelled?.() === true
}

/** Talking over the reply on speakers: playback may duck at once, but the reply is cut only once
 *  the recogniser confirms the user's words (with headphones or an echo-free voice, speech alone). */
export function bargeNeedsConfirm(live: VoiceLive): boolean {
  const { res, s } = live
  return interruptByOf(live) === 'voice' && !s.settings.headphones && !res.ttsEngine.echoCancellable
}

/** "My voice only" engines that verify every word may listen through a reply: nothing unverified
 *  reaches the session, so the reply is cut only by the owner's verified words. */
export function verifiedBarge(live: VoiceLive): boolean {
  return (
    live.res.sttEngine.verifiedInputOnly === true &&
    live.res.sttEngine.verifiesDuringPlayback === true
  )
}
