// The speaker of the `speech-synthesis` engine: one utterance per queued piece, with a watchdog
// on both ends (a missing `start` or `end` otherwise leaves the session deaf).
import type { TtsEvents, TtsSpeaker } from '../../contracts-speech'
import { HeardText, type HeardPieceHandle } from '../heard-text'
import { createSpeechWakeup, speechNow } from '../speech-clock'
import { splitSpeechPiece } from './speech-pieces'

export const SYNTHESIS_WATCHDOG = {
  startMs: 2_500,
  /** A network voice (Google's in Chrome) fetches audio first: measured starts beyond 2.5 s. */
  networkStartMs: 8_000,
  endMinMs: 4_000,
  endMsPerChar: 90,
  endSlackMs: 3_000
} as const

export function endWatchdogMs(chars: number, rate: number): number {
  return Math.max(
    SYNTHESIS_WATCHDOG.endMinMs,
    (chars * SYNTHESIS_WATCHDOG.endMsPerChar) / rate + SYNTHESIS_WATCHDOG.endSlackMs
  )
}

/** What the speaker needs of `speechSynthesis` and its utterances (a fake in tests). */
export type SynthesisPort<V> = {
  speak(text: string, voice: V | null, handlers: UtteranceHandlers): void
  cancel(): void
}

export type UtteranceHandlers = {
  onstart(): void
  onend(): void
  onerror(error: string): void
  onboundary(name: string, charIndex: number): void
}

type Piece = { text: string; heard: HeardPieceHandle; retried: boolean }

export class SpeechSynthesisSpeaker<V> implements TtsSpeaker {
  private readonly heard = new HeardText()
  private readonly watchdog = createSpeechWakeup(() => this.fail(true))
  private queue: Piece[] = []
  private current: { piece: Piece; token: number; started: boolean } | null = null
  private token = 0
  private audible = false
  private replyFailed = false
  private disposed = false
  private drainWaiters: (() => void)[] = []

  constructor(
    private readonly port: SynthesisPort<V>,
    private readonly voice: V | null,
    private readonly fallbackVoice: V | null,
    private readonly rate: number,
    private readonly events: TtsEvents,
    private readonly startMs: number = SYNTHESIS_WATCHDOG.startMs
  ) {}

  beginReply(): void {
    this.replyFailed = false
    this.heard.reset()
  }

  say(text: string): void {
    if (this.disposed || this.replyFailed) {
      return
    }
    for (const chunk of splitSpeechPiece(text)) {
      this.queue.push({ text: chunk, heard: this.heard.add(chunk), retried: false })
    }
    if (!this.current) {
      this.next()
    }
  }

  drained(): Promise<void> {
    if (!this.current && this.queue.length === 0) {
      return Promise.resolve()
    }
    return new Promise((resolve) => this.drainWaiters.push(resolve))
  }

  // Measured on Windows (item 7 of the speech brief): after pause() the voice keeps going for
  // about 0.7 s, so the engine reports `pausable: false` and these do nothing.
  pause(): void {}

  resume(): void {}

  /** The caller's own stop: the speaker falls silent without an onIdle. */
  cancel(): string {
    const heard = this.heard.heard(speechNow(), this.rate)
    this.queue = []
    this.current = null
    this.token += 1
    this.watchdog.clear()
    this.port.cancel()
    this.audible = false
    this.settleDrained()
    return heard
  }

  dispose(): void {
    this.cancel()
    this.disposed = true
  }

  private next(): void {
    const piece = this.queue.shift()
    if (!piece) {
      this.current = null
      this.watchdog.clear()
      if (this.audible) {
        this.audible = false
        this.events.onIdle()
      }
      this.settleDrained()
      return
    }
    this.speak(piece, piece.retried ? this.fallbackVoice : this.voice)
  }

  private speak(piece: Piece, voice: V | null): void {
    const token = ++this.token
    const current = { piece, token, started: false }
    this.current = current
    const live = (): boolean => this.current === current && this.token === token
    let deadline = 0
    let lastBoundary = -1
    this.watchdog.at(
      speechNow() + (voice === this.voice ? this.startMs : SYNTHESIS_WATCHDOG.startMs)
    )
    this.port.speak(piece.text, voice, {
      onstart: () => {
        if (!live()) {
          this.silenceLateStart(current)
          return
        }
        if (current.started) {
          return
        }
        current.started = true
        const nowMs = speechNow()
        this.heard.started(piece.heard, nowMs)
        deadline = nowMs + endWatchdogMs(piece.text.length, this.rate)
        this.watchdog.at(deadline)
        if (!this.audible) {
          this.audible = true
          this.events.onStart()
        }
      },
      onend: () => {
        if (!live()) {
          return
        }
        if (!current.started) {
          this.fail(false)
          return
        }
        this.heard.finished(piece.heard)
        this.next()
      },
      onerror: (error) => {
        if (live()) {
          this.fail(error !== 'interrupted' && error !== 'canceled')
        }
      },
      onboundary: (name, charIndex) => {
        if (
          !live() ||
          !current.started ||
          name !== 'word' ||
          charIndex <= lastBoundary ||
          charIndex >= piece.text.length
        ) {
          return
        }
        lastBoundary = charIndex
        this.heard.boundary(piece.heard, charIndex)
        // Slow but progressing voices can take longer than a character count predicts.
        deadline = Math.max(
          deadline,
          speechNow() + endWatchdogMs(piece.text.length - charIndex, this.rate)
        )
        this.watchdog.at(deadline)
      }
    })
  }

  /** An utterance given up on before it started has started anyway (a network voice can ignore
   *  cancel while it fetches): two voices would speak at once. Silence everything and say the
   *  current piece again, once, so exactly one voice is heard. */
  private silenceLateStart(late: { started: boolean }): void {
    if (late.started) {
      return
    }
    late.started = true
    // Before cancel: its "interrupted" for the current piece must not read as a failure.
    this.token += 1
    this.port.cancel()
    const current = this.current
    if (this.disposed || !current) {
      return
    }
    this.watchdog.clear()
    if (current.started) {
      // Restarted from its beginning: what was heard of it so far no longer counts.
      this.heard.playedUpTo(current.piece.heard, 0)
    }
    current.piece.retried = true
    this.queue.unshift(current.piece)
    this.current = null
    this.next()
  }

  private fail(mayRetry: boolean): void {
    const current = this.current
    if (!current) {
      return
    }
    this.token += 1
    this.port.cancel()
    if (mayRetry && !current.started && !current.piece.retried) {
      current.piece.retried = true
      this.queue.unshift(current.piece)
      this.next()
      return
    }
    // Do not estimate progress from elapsed time after a stalled or interrupted utterance.
    this.heard.playedUpTo(current.piece.heard, 0)
    this.replyFailed = true
    this.queue = []
    this.current = null
    this.watchdog.clear()
    this.events.onError({ code: 'tts-failed' })
    if (this.audible) {
      this.audible = false
      this.events.onIdle()
    }
    this.settleDrained()
  }

  private settleDrained(): void {
    if (this.current || this.queue.length > 0) {
      return
    }
    const waiters = this.drainWaiters
    this.drainWaiters = []
    waiters.forEach((resolve) => resolve())
  }
}
