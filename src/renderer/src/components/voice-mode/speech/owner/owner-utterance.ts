import { MAX_SAMPLES, SAMPLE_RATE } from './owner-policy'

const FRAME_SAMPLES = SAMPLE_RATE / 20
const QUIET_FRAMES = 13
const PADDING = 3

export type OwnerClip = { pcm: Float32Array; startedAtMs: number; speechEndedAtMs: number }

// Buffer the whole utterance. After overflow or a busy interval, wait for quiet rather
// than treating the tail of a longer instruction as a new command.
export class OwnerUtterance {
  private frames: Float32Array[] = []
  private started: number | null = null
  private ended = 0
  private quiet = 0
  private dropping = false

  push(samples: Float32Array, at: number, busy: boolean): OwnerClip | 'skipped' | null {
    if (samples.length !== FRAME_SAMPLES || !samples.every(Number.isFinite)) {
      throw new Error('Invalid microphone frame')
    }
    const loud = samples.reduce((sum, x) => sum + x * x, 0) / samples.length >= 0.008 ** 2
    this.quiet = loud ? 0 : this.quiet + 1
    if (busy || this.dropping) {
      this.dropping = this.quiet < QUIET_FRAMES
      return null
    }
    this.frames.push(samples)
    if (loud) {
      this.started ??= at - 50
      this.ended = at
    }
    if (this.started === null) {
      if (this.frames.length > PADDING) {
        this.frames.shift()
      }
      return null
    }
    if ((this.frames.length - this.quiet + PADDING) * FRAME_SAMPLES > MAX_SAMPLES) {
      this.frames = []
      this.started = null
      this.dropping = true
      return 'skipped'
    }
    if (this.quiet < QUIET_FRAMES) {
      return null
    }
    const length = this.frames.length - QUIET_FRAMES + PADDING
    const pcm = new Float32Array(length * FRAME_SAMPLES)
    for (let i = 0; i < length; i++) {
      pcm.set(this.frames[i], i * FRAME_SAMPLES)
    }
    const clip = { pcm, startedAtMs: this.started, speechEndedAtMs: this.ended }
    this.frames = []
    this.started = null
    return clip
  }
}
