// One live recognition session: keeps a recognition running, turns its results into utterances,
// replaces it when the browser ends it or it goes deaf, and stops capture for pause() and
// gate(true): abort and restart, measured to hear again about 10 ms after the restart.
import type { VoiceError } from '../../contracts'
import type { SttEvents, SttSession } from '../../contracts-speech'
import { VoiceFailure } from '../../voice-failure'
import {
  currentCaptureFrame,
  liveCaptureTrack,
  subscribeCaptureFrames,
  type CaptureFrame
} from '../capture-hub'
import { createSpeechWakeup, speechNow } from '../speech-clock'
import { recognitionError, type Recognition } from './recognition-api'
import { ClippedSpeech } from './clipped-speech'
import { RecognitionRestarts } from './recognition-restarts'
import { startRecognitionRun, type RecognitionRun } from './recognition-run'
import { UtteranceTracker, type UtteranceDecision } from './utterance-tracker'

export const WEB_SPEECH_TIMING = {
  /** A monitor speech run this long starts an utterance before its first words arrive. */
  monitorRunMs: 200,
  /** Words must follow the end of that run within this time, else it was speech without words
   *  and the recognition is replaced (Chrome's can stop returning results without ending). */
  wordsAfterRunMs: 1_500,
  /** Chrome's cloud recognition stops returning results after about 65 s of speech, without
   *  ending: a recognition this old is replaced at the next quiet moment. */
  maxRecognitionAgeMs: 45_000,
  /** Replacing it under speech can lose those words: the monitor must be quiet this long. */
  quietBeforeReplaceMs: 300
} as const

export type WebSpeechSessionOptions = {
  lang: string
  processLocally: boolean
  events: SttEvents
  createRecognition: () => Recognition
  secureContext: boolean
}

type FirstStart = { resolve: () => void; reject: (failure: VoiceFailure) => void }

export class WebSpeechSession implements SttSession {
  private readonly tracker = new UtteranceTracker()
  private readonly clipped = new ClippedSpeech(WEB_SPEECH_TIMING)
  private readonly restarts = new RecognitionRestarts()
  private readonly decideWakeup = createSpeechWakeup((nowMs) => this.decide(nowMs))
  private readonly restartWakeup = createSpeechWakeup(() => void this.openRun(null))
  private readonly ageWakeup = createSpeechWakeup((nowMs) => this.replaceIfStale(nowMs, null))
  private readonly unsubscribeFrames: () => void
  private run: RecognitionRun | null = null
  private opening: symbol | null = null
  private paused = false
  private gated = false
  private ended = false
  private announceListening = false
  private reportedFailure = false

  constructor(private readonly options: WebSpeechSessionOptions) {
    this.unsubscribeFrames = subscribeCaptureFrames((frame) => this.onFrame(frame))
  }

  /** Resolves once the first recognition is capturing; rejects with VoiceFailure. */
  begin(): Promise<void> {
    return new Promise<void>((resolve, reject) => void this.openRun({ resolve, reject }))
  }

  pause(): void {
    this.paused = true
    this.clipped.pause()
    this.close()
  }

  mayAllowAt(startedAtMs: number): boolean {
    return this.clipped.mayAllowAt(startedAtMs)
  }

  resume(): void {
    if (this.paused) {
      this.paused = false
      this.reopen()
    }
  }

  gate(gated: boolean): void {
    if (gated !== this.gated) {
      this.gated = gated
      if (gated) {
        this.close()
      } else {
        this.reopen()
      }
    }
  }

  stop(): void {
    this.ended = true
    this.unsubscribeFrames()
    this.clearWakeups()
    this.tracker.abandon()
    this.abortRun()
  }

  private get open(): boolean {
    return !this.paused && !this.gated && !this.ended
  }

  private clearWakeups(): void {
    this.decideWakeup.clear()
    this.restartWakeup.clear()
    this.ageWakeup.clear()
  }

  private close(): void {
    this.clearWakeups()
    this.abortRun()
    if (this.tracker.abandon() && !this.ended) {
      this.options.events.onSpeechEnd()
    }
  }

  private reopen(): void {
    if (this.open && !this.run && !this.opening) {
      this.restarts.reset()
      this.announceListening = true
      void this.openRun(null, true)
    }
  }

  private abortRun(): void {
    this.opening = null
    this.run?.abort()
    this.run = null
  }

  /** Replaces the running recognition, unannounced: nothing is in progress. */
  private replace(): void {
    this.abortRun()
    this.restarts.reset()
    if (this.open) {
      void this.openRun(null)
    }
  }

  private async openRun(first: FirstStart | null, resumeOrUngate = false): Promise<void> {
    const opening = Symbol()
    this.opening = opening
    const track = await liveCaptureTrack()
    if (!this.open || this.run || this.opening !== opening) {
      if (first) {
        this.rejectFirst(first, new VoiceFailure('stt-failed', 'closed before start'))
      }
      return
    }
    this.opening = null
    this.clipped.reopened(track, resumeOrUngate)
    this.tracker.resetResults()
    const startedAtMs = speechNow()
    const run: RecognitionRun = startRecognitionRun({
      recognition: this.options.createRecognition(),
      lang: this.options.lang,
      processLocally: this.options.processLocally,
      track,
      startedAtMs,
      handlers: {
        onAudioStart: () => this.onAudioStart(first),
        onResults: (views) => {
          if (this.open && this.run === run && run.capturing) {
            this.onResults(views)
          }
        },
        onError: (code) => this.onError(run, first, code),
        onEnd: () => {
          if (this.run !== run) {
            return
          }
          if (first && !run.capturing) {
            this.rejectFirst(first, new VoiceFailure('stt-failed', 'ended before capture'))
          } else {
            this.onEnded(run)
          }
        }
      }
    })
    this.run = run
    this.ageWakeup.at(startedAtMs + WEB_SPEECH_TIMING.maxRecognitionAgeMs)
  }

  private onAudioStart(first: FirstStart | null): void {
    this.clipped.capturing(speechNow())
    if (first) {
      first.resolve()
      // The caller holds the session before it hears that capture is on.
      setTimeout(() => {
        if (this.open) {
          this.options.events.onListening()
        }
      }, 0)
    } else if (this.announceListening) {
      this.announceListening = false
      this.options.events.onListening()
    }
  }

  private onError(run: RecognitionRun, first: FirstStart | null, code: string): void {
    const mapped = recognitionError(code, this.options.secureContext)
    if (!mapped || this.run !== run) {
      return
    }
    if (first && !run.capturing) {
      this.rejectFirst(first, new VoiceFailure(mapped.error.code, mapped.error.detail))
      return
    }
    if (mapped.fatal) {
      this.close()
      this.ended = true
    }
    this.report(mapped.error)
  }

  private rejectFirst(first: FirstStart, failure: VoiceFailure): void {
    this.stop()
    first.reject(failure)
  }

  private report(error: VoiceError): void {
    if (error.code === 'stt-failed') {
      if (this.reportedFailure) {
        return
      }
      this.reportedFailure = true
    }
    this.options.events.onError(error)
  }

  private onEnded(run: RecognitionRun): void {
    this.run = null
    if (!this.open) {
      return
    }
    this.deliver(this.tracker.flush())
    if (this.tracker.abandon()) {
      this.options.events.onSpeechEnd()
    }
    const decision = this.restarts.ended(run.startedAtMs, speechNow())
    if (decision.failed) {
      this.reportedFailure = false
      this.report({ code: 'stt-failed', detail: 'recognition keeps ending' })
    }
    this.restartWakeup.at(speechNow() + decision.delayMs)
  }

  private onResults(views: readonly { text: string; final: boolean }[]): void {
    const { started, partial } = this.tracker.observe(views, speechNow())
    if (started) {
      this.options.events.onSpeechStart()
    }
    if (partial !== null && !this.clipped.covers(this.tracker.startedAtMs ?? speechNow())) {
      this.reportedFailure = false
      this.options.events.onPartial(partial)
    }
    this.schedule()
  }

  private onFrame(frame: CaptureFrame): void {
    if (!this.open || !this.run) {
      return
    }
    if (this.clipped.frame(frame, this.run.capturing, this.tracker)) {
      this.options.events.onSpeechStart()
    }
    this.schedule()
    this.replaceIfStale(frame.atMs, frame)
  }

  private replaceIfStale(nowMs: number, frame: CaptureFrame | null): void {
    const run = this.run
    const recover =
      frame && this.clipped.needsFreshRun(nowMs, WEB_SPEECH_TIMING.quietBeforeReplaceMs)
    if (
      !this.open ||
      !run ||
      (!recover && nowMs - run.startedAtMs < WEB_SPEECH_TIMING.maxRecognitionAgeMs)
    ) {
      return
    }
    const quiet =
      frame === null
        ? currentCaptureFrame() === null
        : !frame.speaking && nowMs - frame.lastSpeechAtMs >= WEB_SPEECH_TIMING.quietBeforeReplaceMs
    if (quiet && !this.tracker.inProgress) {
      this.replace()
    } else if (frame === null) {
      this.ageWakeup.at(nowMs + WEB_SPEECH_TIMING.quietBeforeReplaceMs * 10)
    }
  }

  private schedule(): void {
    const due = this.tracker.nextDueAtMs()
    if (due === null) {
      this.decideWakeup.clear()
    } else {
      this.decideWakeup.at(due)
    }
  }

  private decide(nowMs: number): void {
    if (this.open) {
      this.deliver(this.tracker.decide(nowMs))
      this.schedule()
    }
  }

  private deliver(decision: UtteranceDecision | null): void {
    if (!decision) {
      return
    }
    if (decision.kind === 'no-words') {
      this.options.events.onSpeechEnd()
      this.replace()
      return
    }
    if (this.clipped.discard(decision)) {
      // Its beginning was never heard: the words left could mean the opposite. No utterance.
      this.options.events.onSpeechEnd()
    } else {
      this.options.events.onUtterance(decision.text, decision.timing)
    }
    if (decision.continues) {
      this.options.events.onSpeechStart()
    }
  }
}
