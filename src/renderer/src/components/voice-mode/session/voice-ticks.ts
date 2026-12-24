// Every time-based rule, evaluated on each event and each backstop tick by comparing `now()`:
// hearing exits, deadlines, held utterances, the working cue and the end rules (3.1, 3.7, 3.9).
import type { VoicePhase } from '../contracts'
import type { VoiceLive } from './voice-live-state'
import { currentTurn, interruptByOf, now } from './voice-live-state'
import { notHeard, resendAborted } from './voice-listen'
import { speakerTick } from './voice-speak'
import { applyAtListening } from './voice-live-settings'
import { expireListenRequest } from './voice-listen-done'
import { VOICE_LINES } from './voice-spoken-lines'

const HEARING_QUIET_MS = 1_000
const ABORT_CAP_MS = 10_000
const FIRST_EVENT_MS = 8_000
const FIRST_EVENT_FIRST_TURN_MS = 15_000
const WHOLE_TURN_MS = 45_000
const HELD_UTTERANCE_MS = 15_000
const BRAIN_OPEN_MS = 45_000
const WORKING_REPEAT_MS = 2_500
const WORKING_MAX = 4
const BUSY_IDLE_MS = 30 * 60_000
const MAX_SESSION_MS = 60 * 60_000
const ENDING_SOON_MS = 20_000

function phaseOf(live: VoiceLive): VoicePhase {
  const { s } = live
  if (!s.listeningOnce) {
    return 'starting'
  }
  if (s.unit) {
    return s.audible ? 'speaking' : 'thinking'
  }
  if (s.pending || s.held) {
    return 'thinking'
  }
  if (s.aborted || s.sttSpeechStartAtMs !== null || s.hearingFromMonitorAtMs !== null) {
    return 'hearing'
  }
  return 'listening'
}

function monitorQuiet(live: VoiceLive, ms: number, at: number): boolean {
  const monitor = live.res.monitorRunning ? live.res.monitor : null
  return monitor === null || (!monitor.speaking() && at - monitor.lastSpeechAtMs() >= ms)
}

function endRules(live: VoiceLive, at: number): void {
  const { s, res } = live
  if (s.ending || !s.listeningOnce) {
    return
  }
  const waiting = s.queue.request !== null || (res.bridge?.pending() ?? null) !== null
  const idle = (res.bridge?.agentWork() ?? 'idle') === 'idle' && !waiting
  if (idle && !s.wasIdle) {
    s.idleSinceMs = at
  }
  s.wasIdle = idle
  const idleEnd = idle
    ? Math.max(s.lastUtteranceAtMs, s.idleSinceMs) + s.settings.idleEndMinutes * 60_000
    : s.lastUtteranceAtMs + BUSY_IDLE_MS
  const maxEnd = s.sessionStartAtMs + MAX_SESSION_MS
  const endAt = Math.min(idleEnd, maxEnd)
  if (at >= endAt) {
    s.ending = true
    const reason = maxEnd <= idleEnd ? 'max-duration' : 'idle'
    if (s.unit) {
      live.ops.cutUnit({ kind: 'button' })
    }
    live.ops.speakLine(VOICE_LINES.ending, () => live.ops.end(reason))
    return
  }
  if (at >= endAt - ENDING_SOON_MS && s.endingSoonFor !== endAt) {
    s.endingSoonFor = endAt
    live.store.patch({ hint: 'ending-soon' })
    live.ops.cue('attention')
    if (s.unit === null && live.store.get().phase === 'listening') {
      live.ops.speakLine(VOICE_LINES.endingSoon)
    }
  }
}

function tick(live: VoiceLive): void {
  if (live.ended) {
    return
  }
  const at = now(live)
  const { s, res } = live
  speakerTick(live, at)
  expireListenRequest(live, at)
  const due = s.waiters.filter((waiter) => waiter.atMs <= at)
  s.waiters = s.waiters.filter((waiter) => waiter.atMs > at)
  due.forEach((waiter) => waiter.resolve())
  if (
    s.hearingFromMonitorAtMs !== null &&
    !s.sttReportedSound &&
    s.unit === null &&
    monitorQuiet(live, HEARING_QUIET_MS, at)
  ) {
    s.hearingFromMonitorAtMs = null
    if (s.aborted) {
      resendAborted(live)
    } else {
      notHeard(live)
      live.ops.refreshPhase()
    }
  }
  if (s.aborted && !s.aborted.sttReported && at - s.aborted.abortedAtMs >= ABORT_CAP_MS) {
    resendAborted(live)
  }
  const turn = currentTurn(live)
  if (turn && !turn.brainDone) {
    const firstLimit = s.turnsRun <= 1 ? FIRST_EVENT_FIRST_TURN_MS : FIRST_EVENT_MS
    const late =
      (turn.firstEventAtMs === null && at - turn.calledAtMs > firstLimit) ||
      at - turn.calledAtMs > WHOLE_TURN_MS
    if (late) {
      live.ops.failTurn(turn, { code: 'layer-failed', detail: 'deadline' })
    }
  }
  if (s.held && at - s.held.heldAtMs > HELD_UTTERANCE_MS) {
    s.held = null
    live.store.patch({ hint: null })
    if (live.streak.fail(at)) {
      live.ops.fatal({ code: 'layer-failed', detail: 'not ready' })
      return
    }
    // 3.6: a recoverable failure is said aloud, not only shown.
    live.store.patch({ notice: { code: 'layer-failed' } })
    live.ops.refreshPhase()
    live.ops.speakLine(VOICE_LINES.failedTurn)
  }
  if (!res.brainReady && at - s.pressAtMs > BRAIN_OPEN_MS) {
    live.ops.fatal({ code: 'layer-failed', detail: 'open deadline' })
    return
  }
  if (s.working && !s.audible && at >= s.working.nextAtMs) {
    if (s.working.count < WORKING_MAX && s.unit !== null) {
      live.ops.cue('working')
      s.working = { count: s.working.count + 1, nextAtMs: at + WORKING_REPEAT_MS }
    } else {
      s.working = null
    }
  }
  endRules(live, at)
  if (live.ended) {
    return
  }
  applyAtListening(live)
  res.bridge?.tick(at)
  live.ops.dispatch()
}

export function installTicks(live: VoiceLive): void {
  live.ops.tick = () => tick(live)
  live.ops.refreshPhase = () => {
    if (!live.ended) {
      live.store.patch({ phase: phaseOf(live), interruptBy: interruptByOf(live) })
    }
  }
  live.ops.cue = (cue) => {
    live.s.lastCueAtMs = now(live)
    live.res.cue?.play(cue)
  }
  live.ops.waitUntil = (atMs, signal) =>
    new Promise<void>((resolve) => {
      if (now(live) >= atMs || signal.aborted || live.ended) {
        resolve()
        return
      }
      live.s.waiters.push({ atMs, resolve })
      live.deps.clock.after(atMs - now(live), () => live.ops.tick())
      signal.addEventListener('abort', () => resolve(), { once: true })
    })
}
