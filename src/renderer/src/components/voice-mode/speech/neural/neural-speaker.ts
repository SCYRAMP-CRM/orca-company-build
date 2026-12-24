// Plays the neural voice through the page's own audio graph: each queued piece is generated as a
// stream of PCM chunks and scheduled back to back on a dedicated AudioContext, so playback is
// gapless while generation stays ahead, pause() suspends exactly that context, and cancel() stops
// at once and knows how far each piece got.
import type { TtsEvents, TtsSpeaker } from '../../contracts-speech'
import { HEARD_ESTIMATE, HeardText, type HeardPieceHandle } from '../heard-text'
import type { PcmStream } from './phonon-runtime'

/** Scheduling lead for the first chunk after silence or an underrun. */
const LEAD_S = 0.05

export type PcmSource = {
  readonly sampleRate: number
  stream(text: string): PcmStream
}

type Piece = {
  text: string
  heard: HeardPieceHandle
  startS: number | null
  endS: number
  complete: boolean
  sources: AudioBufferSourceNode[]
}

export class NeuralSpeaker implements TtsSpeaker {
  private readonly heard = new HeardText()
  private pieces: Piece[] = []
  private generating: { piece: Piece; stream: PcmStream } | null = null
  private playheadS = 0
  private audible = false
  private paused = false
  private disposed = false
  private generation = 0
  private drainWaiters: (() => void)[] = []

  constructor(
    private readonly context: AudioContext,
    private readonly source: PcmSource,
    private readonly events: TtsEvents
  ) {}

  beginReply(): void {
    this.heard.reset()
  }

  say(text: string): void {
    const trimmed = text.trim()
    if (this.disposed || trimmed === '') {
      return
    }
    this.pieces.push({
      text: trimmed,
      heard: this.heard.add(trimmed),
      startS: null,
      endS: 0,
      complete: false,
      sources: []
    })
    if (!this.generating) {
      void this.pump(this.generation)
    }
  }

  drained(): Promise<void> {
    return this.pieces.length === 0
      ? Promise.resolve()
      : new Promise((resolve) => this.drainWaiters.push(resolve))
  }

  pause(): void {
    if (!this.paused) {
      this.paused = true
      void this.context.suspend().catch(() => undefined)
    }
  }

  resume(): void {
    if (this.paused && !this.disposed) {
      this.paused = false
      void this.context.resume().catch(() => undefined)
    }
  }

  /** The caller's own stop: silent at once, without an onIdle. */
  cancel(): string {
    const nowS = this.context.currentTime
    for (const piece of this.pieces) {
      this.notePlayed(piece, nowS)
    }
    const heard = this.heard.heard(performance.now(), 1)
    this.generation += 1
    this.generating?.stream.cancel()
    this.generating = null
    for (const piece of this.pieces) {
      for (const node of piece.sources) {
        node.onended = null
        try {
          node.stop()
        } catch {
          // Not started yet.
        }
        node.disconnect()
      }
    }
    this.pieces = []
    this.playheadS = 0
    this.audible = false
    this.resume()
    this.settle()
    return heard
  }

  dispose(): void {
    this.cancel()
    this.disposed = true
    void this.context.close().catch(() => undefined)
  }

  private async pump(generation: number): Promise<void> {
    while (generation === this.generation) {
      const piece = this.pieces.find((each) => !each.complete)
      if (!piece) {
        this.generating = null
        this.checkProgress()
        return
      }
      const stream = this.source.stream(piece.text)
      this.generating = { piece, stream }
      try {
        for await (const pcm of stream) {
          if (generation !== this.generation) {
            return
          }
          this.schedule(piece, pcm)
        }
      } catch {
        if (generation !== this.generation) {
          return
        }
        // The voice broke: what already played stays, nothing more is generated this reply.
        this.events.onError({ code: 'tts-failed' })
        this.pieces = this.pieces.filter((each) => each.startS !== null)
        for (const each of this.pieces) {
          each.complete = true
        }
      }
      piece.complete = true
    }
  }

  private schedule(piece: Piece, pcm: Float32Array): void {
    if (pcm.length === 0) {
      return
    }
    const buffer = this.context.createBuffer(1, pcm.length, this.source.sampleRate)
    buffer.getChannelData(0).set(pcm)
    const node = this.context.createBufferSource()
    node.buffer = buffer
    node.connect(this.context.destination)
    const startS = Math.max(this.playheadS, this.context.currentTime + LEAD_S)
    node.start(startS)
    node.onended = () => this.checkProgress()
    this.playheadS = startS + buffer.duration
    if (piece.startS === null) {
      piece.startS = startS
      this.heard.started(piece.heard, performance.now())
    }
    piece.endS = this.playheadS
    piece.sources.push(node)
    if (!this.audible) {
      this.audible = true
      this.events.onStart()
    }
  }

  /** Called as chunks finish playing (audio-thread events, so also while the page is hidden). */
  private checkProgress(): void {
    const nowS = this.context.currentTime
    while (this.pieces[0]?.complete && nowS >= (this.pieces[0]?.endS ?? 0)) {
      const done = this.pieces.shift()
      if (done && done.startS !== null) {
        this.heard.finished(done.heard)
      }
    }
    if (this.pieces.length === 0 && !this.generating) {
      if (this.audible) {
        this.audible = false
        this.events.onIdle()
      }
      this.settle()
    }
  }

  private notePlayed(piece: Piece, nowS: number): void {
    if (piece.startS === null) {
      return
    }
    if (nowS <= piece.startS) {
      this.heard.playedUpTo(piece.heard, 0)
      return
    }
    const playedS = Math.min(nowS, piece.endS) - piece.startS
    if (piece.complete && nowS >= piece.endS) {
      this.heard.finished(piece.heard)
      return
    }
    const totalS = piece.endS - piece.startS
    const chars = piece.complete
      ? (playedS / totalS) * piece.text.length
      : playedS * HEARD_ESTIMATE.charsPerSecond
    this.heard.playedUpTo(piece.heard, Math.floor(chars))
  }

  private settle(): void {
    if (this.pieces.length > 0) {
      return
    }
    const waiters = this.drainWaiters
    this.drainWaiters = []
    waiters.forEach((resolve) => resolve())
  }
}
