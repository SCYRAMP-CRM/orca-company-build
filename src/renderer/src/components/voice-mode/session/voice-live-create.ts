// A fresh live session object with every turn-loop module installed on it.
import type { VoiceChatRef, VoiceLayerId, VoiceModeSettings } from '../contracts'
import type { SttEngine, TtsEngine } from '../contracts-speech'
import type { VoiceCoreDeps } from './voice-core-deps'
import type { VoiceSnapshotStore } from './voice-snapshot-store'
import type { VoiceLive, VoiceLiveOps, VoiceResources } from './voice-live-state'
import { createEchoGuard } from './echo-guard'
import { createPresentedLedger } from './voice-presented-ledger'
import { createVoiceFailureStreak } from './voice-failure-policy'
import { installBrainTurns } from './voice-brain-turn'
import { installUnits } from './voice-units'
import { installTicks } from './voice-ticks'
import { installEnd } from './voice-session-end'

function notInstalled(): never {
  throw new Error('voice-mode: operation not installed')
}

export function createVoiceLive(input: {
  deps: VoiceCoreDeps
  store: VoiceSnapshotStore
  chat: VoiceChatRef
  callId: string | null
  resumedFromHistory: boolean
  settings: VoiceModeSettings
  layer: VoiceLayerId
  sttEngine: SttEngine
  ttsEngine: TtsEngine
  speakLang: string
  onEnded: () => void
}): VoiceLive {
  const at = input.deps.clock.now()
  const res: VoiceResources = {
    cue: null,
    monitor: null,
    monitorRunning: false,
    ttsEngine: input.ttsEngine,
    sttEngine: input.sttEngine,
    speaker: null,
    speakerGeneration: 0,
    stt: null,
    sttGeneration: 0,
    brain: null,
    brainLayer: input.layer,
    brainReady: false,
    nextBrain: null,
    bridge: null,
    releaseLock: null,
    releaseWake: null,
    disposers: []
  }
  const ops: VoiceLiveOps = {
    tick: notInstalled,
    refreshPhase: notInstalled,
    startUserTurn: notInstalled,
    startNewsTurn: notInstalled,
    completeUnit: notInstalled,
    cutUnit: notInstalled,
    clearPlaybackResume: notInstalled,
    speakLine: notInstalled,
    say: notInstalled,
    dispatch: notInstalled,
    failTurn: notInstalled,
    fatal: notInstalled,
    end: notInstalled,
    cue: notInstalled,
    waitUntil: notInstalled
  }
  const live: VoiceLive = {
    deps: input.deps,
    chat: input.chat,
    callId: input.callId,
    resumedFromHistory: input.resumedFromHistory,
    resumedAtMs: at,
    store: input.store,
    res,
    echo: createEchoGuard(),
    ledger: createPresentedLedger(),
    streak: createVoiceFailureStreak(),
    ops,
    ended: false,
    s: {
      pressAtMs: at,
      sessionStartAtMs: at,
      listeningOnce: false,
      speakLang: input.speakLang,
      settings: input.settings,
      sttSpeechStartAtMs: null,
      sttReportedSound: false,
      hearingFromMonitorAtMs: null,
      monitorRunStartMs: null,
      lastSpeechOnsetMs: Number.NEGATIVE_INFINITY,
      lastUserSpeechEndMs: Number.NEGATIVE_INFINITY,
      lastUtteranceAtMs: at,
      idleSinceMs: at,
      wasIdle: true,
      utteranceCutIn: false,
      pending: null,
      held: null,
      aborted: null,
      unit: null,
      turnSeq: 0,
      turnsRun: 0,
      audible: false,
      playbackCount: 0,
      playbackStartAtMs: Number.NEGATIVE_INFINITY,
      lastPlaybackEndMs: Number.NEGATIVE_INFINITY,
      playedSinceIdle: [],
      gated: false,
      ungateAtMs: null,
      lastUngateOrResumeMs: Number.NEGATIVE_INFINITY,
      barge: null,
      replyPieces: null,
      replay: null,
      lastCueAtMs: Number.NEGATIVE_INFINITY,
      working: null,
      queue: { finished: null, error: null, request: null },
      owedRetry: null,
      ignoreCancelledUntilMs: Number.NEGATIVE_INFINITY,
      lastReadout: null,
      waiters: [],
      echoDrops: 0,
      forcedButton: false,
      saidHearMyself: false,
      endingSoonFor: null,
      ending: false,
      connectionLost: false,
      saidLostConnection: false,
      dictationHold: false,
      muted: false,
      reopen: { tts: false, stt: false },
      brainChangeWanted: false,
      fleetGeneration: 0,
      afterTransferNoReplay: false,
      statusGeneration: 0
    }
  }
  installTicks(live)
  installUnits(live)
  installBrainTurns(live)
  installEnd(live, input.onEnded)
  return live
}
