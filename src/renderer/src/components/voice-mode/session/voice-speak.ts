// Shared brief 3.2: the speaker's events, the half-duplex gate and the two-stage barge-in, all
// decided on events (speaker, recogniser, the monitor's 20 Hz messages) by comparing times.
import type { MicMonitor, TtsEvents } from '../contracts-speech'
import type { VoiceLive } from './voice-live-state'
import {
  bargeNeedsConfirm,
  currentTurn,
  interruptByOf,
  now,
  setGate,
  verifiedBarge
} from './voice-live-state'
import { notHeard, speechDuringThinking } from './voice-listen'

const UNGATE_AFTER_MS = 250
const RESUME_AFTER_QUIET_MS = 200
/** Speaker barge-in: how long after the user goes quiet the recogniser may still confirm them
 *  (local models give their words ~0.7-1.3 s late) before the reply resumes. */
const CONFIRM_RESUME_QUIET_MS = 1_500
/** ...and how long its late words may still stop the reply (a cold local model can take ~2-3 s). */
const CONFIRM_LATE_QUIET_MS = 4_000
const FIRST_PLAYBACK_IGNORE_MS = 1_000
const LATER_PLAYBACK_IGNORE_MS = 300

function gateWanted(live: VoiceLive): boolean {
  // Listening through the reply keeps the user's first words; its echo is recognised and dropped.
  if (verifiedBarge(live) || bargeNeedsConfirm(live)) {
    return false
  }
  // "Hey Ryan" and Done: only the cue can cut the reply, so the recogniser stays open through it
  // (other words, and the reply's echo, never reach the brain while no request is open).
  if (live.s.settings.listenDone) {
    return false
  }
  return live.s.forcedButton || !(live.res.sttEngine.echoSafe || live.s.settings.headphones)
}

/** A one-shot wake-up for a time rule. Only a hint: the rule compares `now()` on whatever tick
 *  comes first, so a throttled timer just leaves it to the backstop tick. */
export function wakeAt(live: VoiceLive, atMs: number): void {
  live.deps.clock.after(Math.max(0, atMs - now(live)), () => live.ops.tick())
}

export function sayPiece(live: VoiceLive, text: string): void {
  if (!text.trim()) {
    return
  }
  live.s.playedSinceIdle.push(text)
  // The sentences of the current brain reply, for "go on" and replay after an interruption.
  const unit = live.s.unit
  if (unit?.kind === 'brain') {
    if (live.s.replyPieces?.turn !== unit.turn) {
      live.s.replyPieces = { turn: unit.turn, pieces: [] }
      // A newer reply replaces whatever an older one left to resume.
      live.s.replay = null
    }
    live.s.replyPieces.pieces.push(text)
  }
  live.res.speaker?.say(text)
}

export function ttsEventsFor(live: VoiceLive, generation: number): TtsEvents {
  const current = (): boolean => !live.ended && live.res.speakerGeneration === generation
  return {
    onStart() {
      if (!current()) {
        return
      }
      const at = now(live)
      const { s } = live
      if (s.unit?.kind === 'readout') {
        s.unit.played = false
      }
      s.audible = true
      s.playbackCount += 1
      s.playbackStartAtMs = at
      s.working = null
      if (live.store.get().hint === 'request-sent') {
        live.store.patch({ hint: null })
      }
      const turn = currentTurn(live)
      if (turn && turn.firstAudioAtMs === null) {
        turn.firstAudioAtMs = at
        if (turn.utterance) {
          live.store.patch({ lastFirstAudioMs: Math.round(at - turn.utterance.speechEndedAtMs) })
        }
      }
      if (gateWanted(live)) {
        setGate(live, true)
      }
      live.ops.refreshPhase()
    },
    onIdle() {
      if (!current()) {
        return
      }
      const at = now(live)
      const { s } = live
      // A drained queue alone is no proof of playback: cancellation drains it too.
      if (s.unit?.kind === 'readout') {
        s.unit.played = s.audible
      }
      s.audible = false
      s.lastPlaybackEndMs = at
      live.echo.notePlayed(s.playedSinceIdle.join(' '), at)
      s.playedSinceIdle = []
      if (s.gated) {
        s.ungateAtMs = at + UNGATE_AFTER_MS
        wakeAt(live, s.ungateAtMs)
      }
      // A unit whose words are all queued ends on its drain: listening next, not a thinking flash.
      const unit = s.unit
      if (unit === null || (unit.kind === 'brain' && !unit.turn.brainDone)) {
        live.ops.refreshPhase()
      }
    },
    onError(error) {
      if (!current()) {
        return
      }
      // The reply continues as captions; drop the queue so the turn can finish.
      live.store.patch({ notice: error.code === 'tts-failed' ? error : { code: 'tts-failed' } })
      const { s } = live
      const unit = s.unit
      // What failed was not heard (review MAJ-1, MAJ-15, MAJ-21): a readout stays unpresented (an
      // answer then gets not-read-out and one re-read), and an allow waiting on drained() fails.
      if (unit?.kind === 'readout') {
        unit.cut = true
      } else if (unit?.kind === 'brain') {
        unit.turn.cancelled = true
      }
      const heard = live.res.speaker?.cancel() ?? ''
      if (unit?.kind === 'brain') {
        unit.turn.heard = heard
      }
      const at = now(live)
      s.audible = false
      s.lastPlaybackEndMs = at
      // The engine skips onIdle after a cancel: ungate here, or the recogniser stays closed.
      if (s.gated) {
        s.ungateAtMs = at + UNGATE_AFTER_MS
        wakeAt(live, s.ungateAtMs)
      }
      live.ops.refreshPhase()
    }
  }
}

function inIgnoreWindow(live: VoiceLive): boolean {
  const { s } = live
  const window = s.playbackCount <= 1 ? FIRST_PLAYBACK_IGNORE_MS : LATER_PLAYBACK_IGNORE_MS
  return now(live) - s.playbackStartAtMs < window
}

/** Coordinator's decision on review MAJ-5, MAJ-12, MAJ-18: in button mode the monitor cannot tell
 *  the assistant's voice from the user's, so while it is audible or listening is gated a monitor
 *  run counts neither as the user speaking nor for the not-heard cue. */
function mayBeOwnVoice(live: VoiceLive): boolean {
  return interruptByOf(live) === 'button' && (live.s.audible || live.s.gated)
}

function noteRun(live: VoiceLive, minMs: number): number {
  const start = now(live) - minMs
  live.s.monitorRunStartMs =
    live.s.monitorRunStartMs === null ? start : Math.min(live.s.monitorRunStartMs, start)
  live.s.lastSpeechOnsetMs = Math.max(live.s.lastSpeechOnsetMs, live.s.monitorRunStartMs)
  return live.s.monitorRunStartMs
}

function bargeAllowed(live: VoiceLive): boolean {
  return (
    interruptByOf(live) === 'voice' &&
    live.s.audible &&
    live.s.unit !== null &&
    !inIgnoreWindow(live)
  )
}

/** The monitor's speech listeners, one per threshold the rules use. */
export function watchMonitor(live: VoiceLive, monitor: MicMonitor): (() => void)[] {
  const stop: (() => void)[] = []
  const on = (minMs: number, run: () => void): void => {
    stop.push(
      monitor.subscribeSpeech(
        () => {
          if (!live.ended && !live.s.muted && !live.s.dictationHold && !mayBeOwnVoice(live)) {
            noteRun(live, minMs)
            if (!live.s.settings.listenDone) {
              run()
            }
          }
        },
        { minMs }
      )
    )
  }
  on(150, () => {
    // A barge whose ducked reply already resumed may duck again when the user speaks again.
    if (!bargeAllowed(live) || (live.s.barge && live.s.barge.resumedAtMs === null)) {
      return
    }
    // Duck at once where the voice can pause; otherwise only note it until the words confirm it.
    const paused = live.res.ttsEngine.pausable
    if (paused) {
      live.res.speaker?.pause()
    }
    if (paused || bargeNeedsConfirm(live)) {
      live.s.barge = { pausedAtMs: now(live), paused, resumedAtMs: null }
      setGate(live, false)
    }
  })
  on(200, () => {
    if (currentTurn(live) && !live.s.audible) {
      speechDuringThinking(live, 'monitor')
    }
  })
  on(250, () => {
    // Nothing heard: the user spoke while the recogniser could not listen.
    if (live.s.gated && interruptByOf(live) === 'button' && !inIgnoreWindow(live)) {
      notHeard(live)
    }
  })
  // With headphones or an echo-free voice, speech alone cuts the reply; on speakers only the
  // recogniser's confirmed words do (sttEventsFor), since the sound may still be the reply's echo.
  on(350, () => {
    if (!live.res.ttsEngine.pausable && bargeAllowed(live) && !bargeNeedsConfirm(live)) {
      live.ops.cutUnit({ kind: 'speech' })
    }
  })
  on(450, () => {
    if (live.s.barge && !bargeNeedsConfirm(live)) {
      live.ops.cutUnit({ kind: 'speech' })
    }
  })
  stop.push(
    monitor.subscribeLevel((level) => {
      live.store.emitLevel(level)
      live.ops.tick()
    })
  )
  stop.push(monitor.subscribeLost((error) => live.ops.fatal(error)))
  return stop
}

/** Time rules of the speaker side, evaluated on every tick. */
export function speakerTick(live: VoiceLive, at: number): void {
  const { s, res } = live
  if (s.gated && s.ungateAtMs !== null && at >= s.ungateAtMs && !s.audible) {
    setGate(live, false)
  }
  const monitor = res.monitorRunning ? res.monitor : null
  const quietFor = (ms: number): boolean =>
    monitor === null || (!monitor.speaking() && at - monitor.lastSpeechAtMs() >= ms)
  if (monitor && !monitor.speaking()) {
    s.monitorRunStartMs = null
  }
  if (!s.barge) {
    return
  }
  if (!bargeNeedsConfirm(live)) {
    // Headphones or an echo-free voice: quiet means it was nothing; carry on as before.
    if (quietFor(RESUME_AFTER_QUIET_MS)) {
      const { paused } = s.barge
      s.barge = null
      if (paused) {
        res.speaker?.resume()
      }
      if (gateWanted(live)) {
        setGate(live, true)
      }
      s.lastUngateOrResumeMs = at
    }
    return
  }
  // Speakers: not confirmed yet (noise, echo, another voice, a rejected speaker). A ducked reply
  // carries on, but the recogniser was never closed, so its words may still arrive and confirm it
  // until the user has been quiet for a while; none of what it heard is discarded.
  if (s.barge.paused && s.barge.resumedAtMs === null && quietFor(CONFIRM_RESUME_QUIET_MS)) {
    s.barge.resumedAtMs = at
    res.speaker?.resume()
  }
  if (quietFor(CONFIRM_LATE_QUIET_MS)) {
    s.barge = null
  }
}
