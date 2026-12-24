// The microphone monitor: an echo-cancelled capture for the level meter and for hearing the user
// talk over the assistant. Cheap to create; the capture code loads in start().
import type { VoiceError } from '../../contracts'
import type { MicMonitor } from '../../contracts-speech'
import {
  analyzeDictationAudioLevel,
  createDictationMeterAnalyzerState,
  type DictationMeterAnalyzerState
} from '../../../../../../shared/speech/dictation/dictation-audio-meter'
import { toVoiceError, VoiceFailure } from '../../voice-failure'
import { publishCaptureFrame, publishCaptureStarting, publishLiveTrack } from '../capture-hub'
import { createOnsetState, detectSpeechOnset, type OnsetState } from './speech-onset-detector'

export type MicCaptureOpener = (handlers: {
  onLevel(level: { rms: number; peak: number }, atMs: number): void
  onEnded(): void
}) => Promise<{ track: MediaStreamTrack; close(): void }>

type SpeechSubscriber = { listener: () => void; minMs: number; firedForRun: number | null }

const openBrowserCapture: MicCaptureOpener = async (handlers) =>
  (await import('./mic-capture')).openMicCapture(handlers)

export class BrowserMicMonitor implements MicMonitor {
  private capture: { track: MediaStreamTrack; close(): void } | null = null
  private generation = 0
  private starting: Promise<void> | null = null
  private meter: DictationMeterAnalyzerState = createDictationMeterAnalyzerState()
  private onset: OnsetState = createOnsetState()
  private readonly levelListeners = new Set<(level: number) => void>()
  private readonly speechSubscribers = new Set<SpeechSubscriber>()
  private readonly lostListeners = new Set<(error: VoiceError) => void>()

  constructor(private readonly openCapture: MicCaptureOpener = openBrowserCapture) {}

  start(): Promise<void> {
    if (this.capture) {
      return Promise.resolve()
    }
    if (this.starting) {
      return this.starting
    }
    const generation = ++this.generation
    const opening = this.open(generation)
    this.starting = opening
    publishCaptureStarting(opening)
    void opening.then(
      () => this.clearStarting(opening),
      () => this.clearStarting(opening)
    )
    return opening
  }

  stop(): void {
    this.generation += 1
    this.starting = null
    this.capture?.close()
    this.capture = null
    publishLiveTrack(null)
    this.resetAnalysis()
  }

  subscribeLevel(listener: (level: number) => void): () => void {
    this.levelListeners.add(listener)
    return () => {
      this.levelListeners.delete(listener)
    }
  }

  subscribeSpeech(listener: () => void, options: { minMs: number }): () => void {
    const subscriber: SpeechSubscriber = { listener, minMs: options.minMs, firedForRun: null }
    this.speechSubscribers.add(subscriber)
    return () => {
      this.speechSubscribers.delete(subscriber)
    }
  }

  subscribeLost(listener: (error: VoiceError) => void): () => void {
    this.lostListeners.add(listener)
    return () => {
      this.lostListeners.delete(listener)
    }
  }

  speaking(): boolean {
    return this.onset.speaking
  }

  lastSpeechAtMs(): number {
    return this.onset.lastSpeechAtMs
  }

  echoCancelled(): boolean {
    return this.capture?.track.getSettings().echoCancellation === true
  }

  /** One level window from the audio thread. */
  onLevel(level: { rms: number; peak: number }, atMs: number): void {
    this.meter = analyzeDictationAudioLevel(level, atMs, this.meter)
    this.onset = detectSpeechOnset(this.onset, level.rms, atMs)
    const run = this.onset.runStartedAtMs
    for (const subscriber of this.speechSubscribers) {
      if (
        run !== null &&
        subscriber.firedForRun !== run &&
        this.onset.speechMs >= subscriber.minMs
      ) {
        subscriber.firedForRun = run
        subscriber.listener()
      }
    }
    const shown = Math.round(this.meter.level * 100) / 100
    for (const listener of this.levelListeners) {
      listener(shown)
    }
    publishCaptureFrame({
      atMs,
      speaking: this.onset.speaking,
      runStartedAtMs: run,
      lastSpeechAtMs: this.onset.lastSpeechAtMs,
      speechMs: this.onset.speechMs
    })
  }

  private async open(generation: number): Promise<void> {
    let capture: { track: MediaStreamTrack; close(): void }
    try {
      capture = await this.openCapture({
        onLevel: (level, atMs) => {
          if (this.generation === generation) {
            this.onLevel(level, atMs)
          }
        },
        onEnded: () => {
          if (this.generation === generation) {
            this.lost()
          }
        }
      })
    } catch (error) {
      const voiceError = toVoiceError(error)
      throw new VoiceFailure(
        voiceError.code === 'unknown' ? 'mic-missing' : voiceError.code,
        voiceError.detail
      )
    }
    if (this.generation !== generation) {
      capture.close()
      return
    }
    this.resetAnalysis()
    this.capture = capture
    publishLiveTrack(capture.track)
  }

  private lost(): void {
    this.stop()
    for (const listener of this.lostListeners) {
      listener({ code: 'mic-missing', detail: 'track ended' })
    }
  }

  private clearStarting(opening: Promise<void>): void {
    if (this.starting === opening) {
      this.starting = null
    }
  }

  private resetAnalysis(): void {
    this.meter = createDictationMeterAnalyzerState()
    this.onset = createOnsetState()
    for (const subscriber of this.speechSubscribers) {
      subscriber.firedForRun = null
    }
  }
}
