// Shared brief 3.6 and 3.7: every exit releases the microphone, speaker, cue player, brain, bridge
// and lock. A fatal failure speaks a fixed reason if speech still works and leaves phase `error`.
import type { VoiceError } from '../contracts'
import type { VoiceLive, VoiceResources } from './voice-live-state'
import { currentTurn } from './voice-live-state'
import { fatalLine } from './voice-spoken-lines'

const CUE_TAIL_MS = 1_000
const FATAL_LINE_MAX_MS = 8_000

function quietly(run: () => void): void {
  try {
    run()
  } catch {
    // Releasing must go on past a part that fails to release.
  }
}

/** Releases everything but, when asked, the speaker and the cue player (they play a last word). */
export function releaseVoiceResources(
  res: VoiceResources,
  keep: { speaker: boolean; cue: boolean } = { speaker: false, cue: false }
): void {
  const { stt, monitor, brain, nextBrain, bridge, releaseLock, releaseWake, disposers } = res
  res.stt = null
  res.sttGeneration += 1
  res.brain = null
  res.nextBrain = null
  res.bridge = null
  res.releaseLock = null
  res.releaseWake = null
  res.disposers = []
  disposers.forEach((dispose) => quietly(dispose))
  quietly(() => stt?.stop())
  if (monitor && res.monitorRunning) {
    quietly(() => monitor.stop())
  }
  res.monitorRunning = false
  for (const closing of [brain, nextBrain?.brain]) {
    if (closing) {
      quietly(() => {
        void closing.close().catch(() => {})
      })
    }
  }
  quietly(() => bridge?.dispose())
  quietly(() => releaseLock?.())
  quietly(() => releaseWake?.())
  if (!keep.speaker) {
    const speaker = res.speaker
    res.speaker = null
    res.speakerGeneration += 1
    quietly(() => speaker?.cancel())
    quietly(() => speaker?.dispose())
  }
  if (!keep.cue) {
    const cue = res.cue
    res.cue = null
    quietly(() => cue?.dispose())
  }
}

function stopTurnAndWaiters(live: VoiceLive): void {
  const turn = currentTurn(live)
  if (turn) {
    turn.abort.abort()
    turn.cancelled = true
  }
  live.s.unit = null
  live.s.listenRequest = null
  const waiters = live.s.waiters
  live.s.waiters = []
  waiters.forEach((waiter) => waiter.resolve())
}

export function installEnd(live: VoiceLive, onEnded: () => void): void {
  const { clock } = live.deps
  live.ops.fatal = (error: VoiceError) => {
    if (live.ended) {
      return
    }
    live.ended = true
    if (live.callId) {
      live.deps.history?.end(live.callId, clock.now())
    }
    stopTurnAndWaiters(live)
    releaseVoiceResources(live.res, { speaker: true, cue: true })
    const { speaker, cue } = live.res
    live.res.speaker = null
    live.res.speakerGeneration += 1
    live.res.cue = null
    live.store.patch({
      phase: 'error',
      error,
      lastEndReason: 'error',
      hint: null,
      collectingRequest: false,
      userCaption: ''
    })
    quietly(() => cue?.play('error'))
    clock.after(CUE_TAIL_MS, () => quietly(() => cue?.dispose()))
    if (speaker) {
      let disposed = false
      const dispose = (): void => {
        if (!disposed) {
          disposed = true
          quietly(() => speaker.dispose())
        }
      }
      quietly(() => {
        speaker.cancel()
        speaker.beginReply()
        speaker.say(fatalLine(error.code))
        void speaker.drained().then(dispose, dispose)
      })
      clock.after(FATAL_LINE_MAX_MS, dispose)
    }
    onEnded()
  }
  live.ops.end = (reason) => {
    if (live.ended) {
      return
    }
    live.ended = true
    if (live.callId) {
      live.deps.history?.end(live.callId, clock.now())
    }
    stopTurnAndWaiters(live)
    const cue = live.res.cue
    live.res.cue = null
    releaseVoiceResources(live.res, { speaker: false, cue: true })
    quietly(() => cue?.play('session-end'))
    clock.after(CUE_TAIL_MS, () => quietly(() => cue?.dispose()))
    live.store.patch({
      phase: 'off',
      callId: null,
      lastEndReason: reason,
      hint: null,
      notice: null,
      userCaption: '',
      userCaptionFinal: false,
      collectingRequest: false,
      assistantCaption: ''
    })
    onEnded()
  }
}
