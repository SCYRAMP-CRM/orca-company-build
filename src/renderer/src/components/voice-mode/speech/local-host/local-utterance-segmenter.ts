// Cuts the microphone stream into utterances for local transcription: the same adaptive onset
// detector as the monitor decides when the user talks, a short pre-roll keeps the first syllable,
// and a pause ends the utterance. Time comes from the 50 ms level windows of the audio thread,
// so it keeps running in a hidden tab and needs no timer.
import {
  createOnsetState,
  detectSpeechOnset,
  SPEECH_ONSET,
  type OnsetState
} from '../mic-monitor/speech-onset-detector'

export const LOCAL_UTTERANCE = {
  /** Speech in a run before an utterance begins (as the monitor's run before Web Speech). */
  speechStartMs: 200,
  /** Audio kept from before the run started. */
  preRollMs: 300,
  /** An utterance is sent to the computer only once it holds this much speech; one that ends
   *  first is noise and never leaves the browser, so Whisper gets no click to invent words for. */
  minSpeechMs: 300,
  /** Quiet after the last speech that ends an utterance. */
  endQuietMs: 700,
  /** A longer utterance is ended here and the talk continues in the next one. */
  maxUtteranceMs: 25_000,
  /** Recent audio kept while nobody talks, for the pre-roll. */
  ringMs: 1_500
} as const

export type UtteranceTiming = { startedAtMs: number; speechEndedAtMs: number }

export type SegmenterEvent =
  /** The user is talking: these frames (pre-roll first) open the utterance. */
  | { type: 'begin'; frames: Float32Array[] }
  /** The open utterance has enough speech to be worth transcribing; until then it stays local. */
  | { type: 'confirm' }
  /** More audio of the open utterance. */
  | { type: 'audio'; frame: Float32Array }
  /** The utterance is over. `keep` false: never confirmed, drop it unheard. */
  | { type: 'end'; keep: boolean; speechEndedAtMs: number; continues: boolean }

type Frame = { samples: Float32Array; atMs: number }

type Open = { beganAtMs: number; speechMs: number; lastSpeechAtMs: number; confirmed: boolean }

export class LocalUtteranceSegmenter {
  constructor(private readonly waitForQuiet = false) {}

  private onset: OnsetState = createOnsetState()
  private ring: Frame[] = []
  private open: Open | null = null
  private lastLevelAtMs: number | null = null

  /** One 16 kHz frame from the audio thread; `atMs` is when it arrived (its end). */
  frame(samples: Float32Array, atMs: number): SegmenterEvent[] {
    if (this.open) {
      return [{ type: 'audio', frame: samples }]
    }
    this.ring.push({ samples, atMs })
    while (this.ring.length > 0 && atMs - this.ring[0].atMs > LOCAL_UTTERANCE.ringMs) {
      this.ring.shift()
    }
    return []
  }

  /** One level window (rms) from the audio thread. */
  level(rms: number, atMs: number): SegmenterEvent[] {
    const windowMs =
      this.lastLevelAtMs === null
        ? SPEECH_ONSET.windowMs
        : Math.min(SPEECH_ONSET.maxWindowMs, Math.max(0, atMs - this.lastLevelAtMs))
    this.lastLevelAtMs = atMs
    this.onset = detectSpeechOnset(this.onset, rms, atMs)
    const loud = this.onset.speaking && this.onset.lastSpeechAtMs === atMs
    const open = this.open
    if (open) {
      if (loud) {
        open.speechMs += windowMs
        open.lastSpeechAtMs = atMs
      }
      const events = this.confirmIfEnough(open)
      // After-speech audio is bounded in the queue. Never send half a request at the live split.
      if (!this.waitForQuiet && atMs - open.beganAtMs >= LOCAL_UTTERANCE.maxUtteranceMs) {
        return [...events, this.close(true)]
      }
      if (!this.onset.speaking && atMs - open.lastSpeechAtMs >= LOCAL_UTTERANCE.endQuietMs) {
        return [...events, this.close(false)]
      }
      return events
    }
    const run = this.onset.runStartedAtMs
    if (run === null || this.onset.speechMs < LOCAL_UTTERANCE.speechStartMs) {
      return []
    }
    const from = run - LOCAL_UTTERANCE.preRollMs
    const frames = this.ring.filter((frame) => frame.atMs > from).map((frame) => frame.samples)
    this.ring = []
    const began: Open = {
      beganAtMs: atMs,
      speechMs: this.onset.speechMs,
      lastSpeechAtMs: atMs,
      confirmed: false
    }
    this.open = began
    return [{ type: 'begin', frames }, ...this.confirmIfEnough(began)]
  }

  private confirmIfEnough(open: Open): SegmenterEvent[] {
    if (open.confirmed || open.speechMs < LOCAL_UTTERANCE.minSpeechMs) {
      return []
    }
    open.confirmed = true
    return [{ type: 'confirm' }]
  }

  /** Forget everything heard (gate, pause): the next utterance starts from fresh speech. */
  reset(): void {
    this.onset = createOnsetState()
    this.ring = []
    this.open = null
    this.lastLevelAtMs = null
  }

  private close(capped: boolean): SegmenterEvent {
    const open = this.open
    this.open = null
    this.ring = []
    return {
      type: 'end',
      keep: open?.confirmed === true,
      speechEndedAtMs: open?.lastSpeechAtMs ?? 0,
      continues: capped && this.onset.speaking
    }
  }
}
