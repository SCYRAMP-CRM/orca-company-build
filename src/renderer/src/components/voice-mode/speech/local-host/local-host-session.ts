// One local-transcription session: the microphone tap, the gate and pause rules, and the queue
// that sends utterances to the Orca computer (./local-host-queue).
//
// Privacy: availability is read before the microphone is tapped; nothing captured while gated,
// paused or stopped is sent, and a result that arrives after that is dropped.
import type { VoiceError } from '../../contracts'
import type { SttEvents, SttSession } from '../../contracts-speech'
import { toVoiceError, VoiceFailure } from '../../voice-failure'
import type { LocalCapture, LocalCaptureOpener } from './local-host-capture'
import { LocalHostQueue, type LocalHostQueueDeps } from './local-host-queue'
import { readLocalHostAvailability } from './local-host-status'
import type { HostDictationTransport } from './local-host-transport'
import { LocalUtteranceSegmenter, type SegmenterEvent } from './local-utterance-segmenter'

export type LocalHostSessionDeps = {
  transport: HostDictationTransport
  /** The chosen catalog model; nothing else is ever used for this session. */
  modelId: string
  afterSpeech?: boolean
  openCapture: LocalCaptureOpener
  events: SttEvents
  now: () => number
  newId: () => string
  trace?: LocalHostQueueDeps['trace']
}

export async function startLocalHostSession(deps: LocalHostSessionDeps): Promise<SttSession> {
  const availability = await readLocalHostAvailability(deps.transport, deps.modelId)
  if (!availability.ok) {
    throw new VoiceFailure(availability.error.code, availability.error.detail)
  }
  const session = new LocalHostSession(deps)
  await session.open()
  return session
}

class LocalHostSession implements SttSession {
  private readonly segmenter: LocalUtteranceSegmenter
  private readonly queue: LocalHostQueue
  private capture: LocalCapture | null = null
  private captureToken = 0
  private generation = 0
  private stopped = false
  private paused = false
  private gated = false
  private listeningAtMs = Number.NEGATIVE_INFINITY

  constructor(private readonly deps: LocalHostSessionDeps) {
    this.segmenter = new LocalUtteranceSegmenter(deps.afterSpeech)
    this.queue = new LocalHostQueue({
      transport: deps.transport,
      modelId: deps.modelId,
      afterSpeech: deps.afterSpeech === true,
      events: deps.events,
      now: deps.now,
      newId: deps.newId,
      listeningAtMs: () => this.listeningAtMs,
      fail: (error) => this.fail(error),
      ...(deps.trace ? { trace: deps.trace } : {})
    })
  }

  async open(): Promise<void> {
    // Identifies this capture: a gate keeps it, a pause closes it and the next open makes another.
    const token = ++this.captureToken
    const generation = this.generation
    const capture = await this.deps.openCapture({
      onFrame: (samples, atMs) => this.heard(token, () => this.segmenter.frame(samples, atMs)),
      onLevel: (rms, atMs) => this.heard(token, () => this.segmenter.level(rms, atMs)),
      onEnded: () => {
        if (this.capture === capture && !this.stopped) {
          this.fail({ code: 'mic-missing', detail: 'track ended' })
        }
      }
    })
    if (this.stopped || this.paused || this.generation !== generation) {
      capture.close()
      return
    }
    this.capture = capture
    this.deps.trace?.({ dictationId: '', step: 'capture-open', atMs: this.deps.now() })
    this.announceListening(generation)
  }

  pause(): void {
    if (this.stopped || this.paused) {
      return
    }
    this.paused = true
    this.abandon()
    this.closeCapture()
  }

  resume(): void {
    if (this.stopped || !this.paused) {
      return
    }
    this.paused = false
    void this.open().catch((error: unknown) => {
      if (!this.stopped && !this.paused) {
        const reason = toVoiceError(error)
        this.fail(reason.code === 'unknown' ? { code: 'mic-missing' } : reason)
      }
    })
  }

  gate(gated: boolean): void {
    if (this.stopped || this.gated === gated) {
      return
    }
    this.gated = gated
    if (gated) {
      this.abandon()
    } else if (!this.paused && this.capture) {
      this.segmenter.reset()
      this.announceListening(this.generation)
    }
  }

  mayAllowAt(startedAtMs: number): boolean {
    return startedAtMs >= this.listeningAtMs
  }

  stop(): void {
    if (this.stopped) {
      return
    }
    this.abandon()
    this.stopped = true
    this.closeCapture()
  }

  private closeCapture(): void {
    if (!this.capture) {
      return
    }
    this.capture.close()
    this.capture = null
    this.deps.trace?.({ dictationId: '', step: 'capture-close', atMs: this.deps.now() })
  }

  private announceListening(generation: number): void {
    // After the caller has the session, like the other engines.
    setTimeout(() => {
      if (this.generation === generation && !this.stopped && !this.paused && !this.gated) {
        this.listeningAtMs = this.deps.now()
        this.deps.events.onListening()
      }
    }, 0)
  }

  /** Audio of the current capture reaches the segmenter only while really listening. */
  private heard(token: number, segment: () => SegmenterEvent[]): void {
    if (token === this.captureToken && !this.stopped && !this.paused && !this.gated) {
      this.queue.accept(segment())
    }
  }

  private abandon(): void {
    this.generation += 1
    this.segmenter.reset()
    this.queue.abandon()
  }

  private fail(error: VoiceError): void {
    if (this.stopped) {
      return
    }
    this.stop()
    this.deps.events.onError(error)
  }
}
