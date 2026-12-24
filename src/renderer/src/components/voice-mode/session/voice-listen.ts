// Shared brief 3.1 rules 1, 4 and 6, 3.2 echo rules: what the recogniser reports, turned into
// utterances, hearing exits and the speech-during-thinking abort.
import type { SttEvents, SttUtteranceTiming } from '../contracts-speech'
import type { VoiceLive, VoiceUtterance } from './voice-live-state'
import { bargeNeedsConfirm, currentTurn, now, setGate, verifiedBarge } from './voice-live-state'
import { confirmsInterruption, echoWords } from './echo-guard'
import { continuationKind, continueReply } from './voice-replay'
import { VOICE_LINES } from './voice-spoken-lines'
import { acceptUtterance } from './voice-accept-utterance'
import { collectListenRequest, cueAfterEcho, openRequestFromPartial } from './voice-listen-done'

const CUE_GUARD_MS = 250
const ABORT_JOIN_MS = 10_000
const ECHO_DROPS_TO_BUTTON = 2

export function notHeard(live: VoiceLive): void {
  live.store.patch({ hint: 'not-heard' })
  live.ops.cue('not-heard')
}

function toListening(live: VoiceLive): void {
  live.s.hearingFromMonitorAtMs = null
  live.ops.refreshPhase()
  live.ops.dispatch()
}

export function resendAborted(live: VoiceLive): void {
  const aborted = live.s.aborted
  if (!aborted) {
    return
  }
  live.s.aborted = null
  live.s.hearingFromMonitorAtMs = null
  // The sound that aborted the turn is known now: it must not refuse the re-sent turn (MAJ-6).
  live.ops.startUserTurn({
    ...aborted.utterance,
    replacesAbortedTurn: true,
    onsetsKnownAtMs: now(live)
  })
}

/** Rule 4: speech while thinking, before the reply's first audio, with no action run yet. */
export function speechDuringThinking(live: VoiceLive, source: 'stt' | 'monitor'): void {
  // "Hey Ryan" and Done: a turn exists only for a request the user completed with Done, and new
  // speech is the next request's capture, never a reason to abandon (and later re-send) this one.
  if (live.s.settings.listenDone) {
    return
  }
  const turn = currentTurn(live)
  if (!turn || live.s.audible || turn.firstAudioAtMs !== null || turn.chatChangingRan) {
    return
  }
  turn.abort.abort()
  turn.cancelled = true
  live.res.speaker?.cancel()
  live.s.unit = null
  if (turn.cause === 'user' && turn.utterance) {
    live.s.aborted = {
      utterance: turn.utterance,
      abortedAtMs: now(live),
      sttReported: source === 'stt'
    }
  } else {
    // News waits for the user: put it back, unless something newer came meanwhile.
    live.s.queue.finished ??= turn.news.finished
    live.s.queue.error ??= turn.news.error
  }
  live.s.sttReportedSound = source === 'stt'
  live.s.hearingFromMonitorAtMs = source === 'monitor' ? now(live) : null
  live.ops.refreshPhase()
}

function noteEchoDrop(live: VoiceLive): void {
  // "Hey Ryan" and Done listens through every reply on purpose; its echo is expected and ignored.
  if (live.s.settings.listenDone) {
    return
  }
  live.s.echoDrops += 1
  if (live.s.echoDrops >= ECHO_DROPS_TO_BUTTON && !live.s.forcedButton) {
    live.s.forcedButton = true
    if (live.s.audible) {
      setGate(live, true)
    }
    live.store.patch({ interruptBy: 'button' })
    if (!live.s.saidHearMyself) {
      live.s.saidHearMyself = true
      live.ops.speakLine(VOICE_LINES.hearMyself)
    }
  }
}

function onUtterance(live: VoiceLive, rawText: string, timing: SttUtteranceTiming): void {
  const at = now(live)
  const { s } = live
  // This utterance's own start, as the core stamped it (may be later than its speech end, MAJ-4).
  const ownOnsetMs = s.sttSpeechStartAtMs ?? Number.NEGATIVE_INFINITY
  s.sttSpeechStartAtMs = null
  s.sttReportedSound = true
  if (s.muted || s.dictationHold) {
    return
  }
  // "Hey Ryan" over a reply comes after its echo: keep it from the cue on, past the echo check.
  // A cue's echo starts after the cue, so words begun before a "working" tick are kept.
  const cued = s.settings.listenDone ? cueAfterEcho(live, rawText, timing.startedAtMs) : null
  const beganBeforeCue = s.settings.listenDone && timing.startedAtMs < s.lastCueAtMs
  const cueGuard = cued === null && at - s.lastCueAtMs < CUE_GUARD_MS && !beganBeforeCue
  const verdict = cued
    ? ({ drop: false, text: cued } as const)
    : cueGuard || timing.startedAtMs < s.lastUngateOrResumeMs
      ? ({ drop: true } as const)
      : live.echo.check(rawText, timing.speechEndedAtMs, at, s.playedSinceIdle.join(' '))
  if (verdict.drop) {
    if (!cueGuard) {
      noteEchoDrop(live)
    }
    if (s.aborted) {
      resendAborted(live)
    } else {
      // Unconditionally: 'hearing' from the monitor must not stick behind a fixed line (MIN-15).
      toListening(live)
    }
    return
  }
  let text = verdict.text.trim()
  if (s.settings.listenDone) {
    s.hearingFromMonitorAtMs = null
    // Echo-trimmed words are still the user's: collect what is left rather than lose dictation.
    const request = collectListenRequest(live, text, timing.startedAtMs)
    if (!request) {
      toListening(live)
      return
    }
    text = request
  }
  if (!text) {
    notHeard(live)
    if (s.aborted) {
      resendAborted(live)
    } else {
      toListening(live)
    }
    return
  }
  // "go on", "stop", "wait" about the last reply are handled here and never reach the brain; any
  // other utterance is a new request, and the paused reply is never resumed over it.
  // Words that survived the echo check while the user talked over the reply stop it first.
  if (s.unit !== null && s.audible && (s.barge !== null || verifiedBarge(live))) {
    live.ops.cutUnit({ kind: 'speech' })
  }
  const kind = s.replay && s.unit === null ? continuationKind(text) : null
  if (kind !== null && !(kind === 'backchannel' && !s.replay?.cutBySpeech)) {
    live.ops.cue('heard')
    s.hearingFromMonitorAtMs = null
    live.store.patch({ userCaption: text, userCaptionFinal: true })
    continueReply(live, kind, toListening)
    return
  }
  s.replay = null
  live.ops.cue('heard')
  s.working = { count: 0, nextAtMs: at + 1_500 }
  s.lastUtteranceAtMs = at
  s.lastUserSpeechEndMs = Math.max(s.lastUserSpeechEndMs, timing.speechEndedAtMs)
  s.endingSoonFor = null
  live.store.patch({
    userCaption: text,
    userCaptionFinal: true,
    hint:
      live.store.get().hint === 'ending-soon' || live.store.get().hint === 'not-heard'
        ? null
        : live.store.get().hint
  })
  let utterance: VoiceUtterance = {
    text,
    startedAtMs: timing.startedAtMs,
    speechEndedAtMs: timing.speechEndedAtMs,
    cutIn: s.utteranceCutIn,
    replacesAbortedTurn: false,
    echoTrimmed: !s.settings.listenDone && text !== rawText.trim(),
    onsetsKnownAtMs: Math.max(timing.speechEndedAtMs, ownOnsetMs),
    final: true
  }
  s.utteranceCutIn = false
  if (s.aborted) {
    const aborted = s.aborted
    s.aborted = null
    if (timing.startedAtMs - aborted.abortedAtMs <= ABORT_JOIN_MS) {
      utterance = {
        text: `${aborted.utterance.text} ${text}`,
        startedAtMs: aborted.utterance.startedAtMs,
        speechEndedAtMs: timing.speechEndedAtMs,
        cutIn: aborted.utterance.cutIn || utterance.cutIn,
        replacesAbortedTurn: true,
        onsetsKnownAtMs: utterance.onsetsKnownAtMs,
        final: true
      }
    } else {
      live.ops.startUserTurn({
        ...aborted.utterance,
        replacesAbortedTurn: true,
        onsetsKnownAtMs: at
      })
    }
  }
  s.hearingFromMonitorAtMs = null
  acceptUtterance(live, utterance)
}

/** Recognised words heard over the reply that stop it (see confirmsInterruption). */
function interruptionConfirmed(live: VoiceLive, text: string): boolean {
  const { s } = live
  if (!s.audible || (s.barge === null && !verifiedBarge(live))) {
    return false
  }
  const playing = s.playedSinceIdle.join(' ')
  if (bargeNeedsConfirm(live) || verifiedBarge(live)) {
    return confirmsInterruption(text, playing)
  }
  return echoWords(text).length >= 2 && !live.echo.check(text, now(live), now(live), playing).drop
}

export function sttEventsFor(live: VoiceLive, generation: number): SttEvents {
  const current = (): boolean => !live.ended && live.res.sttGeneration === generation
  return {
    listenDoneEnabled: () => current() && live.s.settings.listenDone === true,
    onOwnerStatus(status) {
      if (!current()) {
        return
      }
      // While a reply plays, the owner check rejecting its own echo is not news.
      if (status === 'owner-skipped' && live.s.listenRequest) {
        live.s.listenRequest.unclear = true
      }
      if (live.s.audible && status !== null && status !== 'owner-loading') {
        return
      }
      const { hint } = live.store.get()
      if (hint === null || hint === 'allow-microphone' || hint.startsWith('owner-')) {
        live.store.patch({ hint: status })
      }
    },
    onListening() {
      if (!current()) {
        return
      }
      live.s.lastUngateOrResumeMs = now(live)
      if (!live.s.listeningOnce) {
        live.s.listeningOnce = true
        live.s.sessionStartAtMs = now(live)
        live.s.lastUtteranceAtMs = now(live)
        live.ops.cue('session-start')
        if (live.store.get().hint === 'allow-microphone') {
          live.store.patch({ hint: live.res.brainReady ? null : 'getting-ready' })
        }
      }
      live.ops.refreshPhase()
      live.ops.dispatch()
    },
    onSpeechStart() {
      if (!current()) {
        return
      }
      const at = now(live)
      live.s.sttSpeechStartAtMs = at
      live.s.lastSpeechOnsetMs = at
      live.s.sttReportedSound = true
      if (live.s.settings.listenDone) {
        live.ops.refreshPhase()
        return
      }
      if (live.s.aborted) {
        live.s.aborted.sttReported = true
      }
      if (live.s.audible) {
        live.s.utteranceCutIn = true
      }
      if (currentTurn(live) && !live.s.audible) {
        speechDuringThinking(live, 'stt')
      }
      live.ops.refreshPhase()
    },
    onPartial(text) {
      if (!current() || now(live) - live.s.lastCueAtMs < CUE_GUARD_MS) {
        return
      }
      if (live.s.settings.listenDone) {
        // Only "Hey Ryan" interrupts in this mode; anything else waits for the final words.
        openRequestFromPartial(live, text)
        return
      }
      live.s.sttReportedSound = true
      if (live.s.aborted) {
        live.s.aborted.sttReported = true
      }
      live.store.patch({ userCaption: text, userCaptionFinal: false })
      if (interruptionConfirmed(live, text)) {
        live.ops.cutUnit({ kind: 'speech' })
      }
    },
    onUtterance(text, timing) {
      if (current()) {
        onUtterance(live, text, timing)
      }
    },
    onSpeechEnd() {
      if (!current()) {
        return
      }
      live.s.sttSpeechStartAtMs = null
      if (live.s.aborted) {
        resendAborted(live)
      } else {
        toListening(live)
      }
    },
    onError(error) {
      if (!current()) {
        return
      }
      if (live.s.listenRequest) {
        live.s.listenRequest.unclear = true
      }
      if (error.code === 'stt-failed' || error.code === 'unknown') {
        live.store.patch({ notice: error })
        return
      }
      live.ops.fatal(error)
    }
  }
}
