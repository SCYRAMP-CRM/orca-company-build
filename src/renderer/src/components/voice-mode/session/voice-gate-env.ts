// The action gate's view of a live session (shared brief 3.4).
import type { createVoiceAct } from './voice-action-gate'
import { currentTurn, now, type VoiceLive } from './voice-live-state'

const SETTLE_STEP_MS = 100
const SETTLE_CAP_MS = 8_000

/** Waits until the recogniser has finished with the speech now under way (one utterance or
 *  nothing); a "Hey Ryan" in it cuts the turn on its own. */
export async function speechSettled(live: VoiceLive, signal: AbortSignal): Promise<boolean> {
  const until = now(live) + SETTLE_CAP_MS
  while (live.s.sttSpeechStartAtMs !== null) {
    if (signal.aborted || live.ended || now(live) >= until) {
      return false
    }
    await live.ops.waitUntil(now(live) + SETTLE_STEP_MS, signal)
  }
  return !signal.aborted && !live.ended
}

/** The gate's `speechSettled` in "Hey Ryan" and Done mode; ordinary voice keeps refusing at once. */
export function listenDoneSettle(
  live: VoiceLive
): ((signal: AbortSignal) => Promise<boolean>) | undefined {
  return live.s.settings.listenDone ? (signal) => speechSettled(live, signal) : undefined
}

export function gateEnv(live: VoiceLive): Parameters<typeof createVoiceAct>[0] {
  return {
    now: () => now(live),
    isCurrent: (turn) => currentTurn(live) === turn,
    bridge: live.res.bridge ?? unreachableBridge(),
    ledger: live.ledger,
    speechOnsetSince: (ms) => live.s.lastSpeechOnsetMs > ms,
    speechSettled: listenDoneSettle(live),
    waitUntil: (atMs, signal) => live.ops.waitUntil(atMs, signal),
    drained: async (turn) => {
      await live.res.speaker?.drained()
      return !turn.cancelled && !turn.abort.signal.aborted
    },
    readRequestNext: () => {
      const request = live.res.bridge?.pending()
      if (request) {
        live.s.queue.request = request
      }
    },
    noteInterruptSent: () => {
      live.s.ignoreCancelledUntilMs = now(live) + 10_000
    },
    voiceMayAllow: (startedAtMs) =>
      live.res.monitorRunning &&
      live.res.monitor !== null &&
      live.res.stt !== null &&
      !live.s.muted &&
      !live.s.dictationHold &&
      (live.res.stt.mayAllowAt?.(startedAtMs) ?? true)
  }
}

function unreachableBridge(): never {
  throw new Error('voice-mode: no bridge')
}
