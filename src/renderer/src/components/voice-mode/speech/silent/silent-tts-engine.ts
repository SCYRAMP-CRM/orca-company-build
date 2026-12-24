// TTS engine `silent`, for tests: plays nothing, but takes the time speech would take and keeps a
// log of what it "said" with timings (`window.__orcaVoiceTest.spoken()`).
import { translate } from '@/i18n/i18n'
import type { TtsEngine, TtsEvents, TtsSpeaker } from '../../contracts-speech'
import { HeardText, type HeardPieceHandle } from '../heard-text'
import { VOICE_TEST_GLOBAL } from '../scripted/scripted-stt-engine'
import { createSpeechWakeup, speechNow } from '../speech-clock'

/** Virtual speaking time per character at rate 1. */
export const SILENT_MS_PER_CHAR = 40

export type SilentSpokenEntry = { text: string; startedAtMs: number; endedAtMs: number | null }

const spokenLog: SilentSpokenEntry[] = []

function installSpokenHook(): void {
  if (typeof window === 'undefined') {
    return
  }
  const existing: unknown = Reflect.get(window, VOICE_TEST_GLOBAL)
  const hooks = { spoken: (): SilentSpokenEntry[] => spokenLog.map((entry) => ({ ...entry })) }
  Reflect.set(
    window,
    VOICE_TEST_GLOBAL,
    typeof existing === 'object' && existing !== null ? Object.assign(existing, hooks) : hooks
  )
}

type Piece = { text: string; heard: HeardPieceHandle; durationMs: number }

class SilentSpeaker implements TtsSpeaker {
  private readonly heard = new HeardText()
  private readonly wakeup = createSpeechWakeup(() => this.finishCurrent())
  private queue: Piece[] = []
  private current: {
    piece: Piece
    entry: SilentSpokenEntry
    remainingMs: number
    since: number
  } | null = null
  private paused = false
  private drainWaiters: (() => void)[] = []

  constructor(
    private readonly rate: number,
    private readonly events: TtsEvents
  ) {}

  beginReply(): void {
    this.heard.reset()
  }

  say(text: string): void {
    const trimmed = text.trim()
    if (trimmed === '') {
      return
    }
    const durationMs = (trimmed.length * SILENT_MS_PER_CHAR) / this.rate
    this.queue.push({ text: trimmed, heard: this.heard.add(trimmed), durationMs })
    if (!this.current) {
      this.startNext(false)
    }
  }

  drained(): Promise<void> {
    if (!this.current && this.queue.length === 0) {
      return Promise.resolve()
    }
    return new Promise((resolve) => this.drainWaiters.push(resolve))
  }

  pause(): void {
    if (this.paused || !this.current) {
      this.paused = true
      return
    }
    this.paused = true
    this.current.remainingMs -= speechNow() - this.current.since
    this.wakeup.clear()
  }

  resume(): void {
    if (!this.paused) {
      return
    }
    this.paused = false
    if (this.current) {
      this.current.since = speechNow()
      this.wakeup.at(this.current.since + this.current.remainingMs)
    }
  }

  cancel(): string {
    const nowMs = speechNow()
    if (this.current && !this.paused) {
      const elapsed = nowMs - this.current.since
      const total = this.current.piece.durationMs
      const playedMs = total - this.current.remainingMs + elapsed
      this.heard.playedUpTo(
        this.current.piece.heard,
        Math.floor((playedMs / total) * this.current.piece.text.length)
      )
    }
    const heard = this.heard.heard(nowMs, this.rate)
    if (this.current) {
      this.current.entry.endedAtMs = nowMs
    }
    this.queue = []
    this.current = null
    this.wakeup.clear()
    this.settle()
    return heard
  }

  dispose(): void {
    this.cancel()
  }

  private startNext(wasAudible: boolean): void {
    const piece = this.queue.shift()
    if (!piece) {
      this.current = null
      if (wasAudible) {
        this.events.onIdle()
      }
      this.settle()
      return
    }
    const nowMs = speechNow()
    const entry: SilentSpokenEntry = { text: piece.text, startedAtMs: nowMs, endedAtMs: null }
    spokenLog.push(entry)
    this.current = { piece, entry, remainingMs: piece.durationMs, since: nowMs }
    this.heard.started(piece.heard, nowMs)
    if (!wasAudible) {
      this.events.onStart()
    }
    if (!this.paused) {
      this.wakeup.at(nowMs + piece.durationMs)
    }
  }

  private finishCurrent(): void {
    const current = this.current
    if (!current) {
      return
    }
    current.entry.endedAtMs = speechNow()
    this.heard.finished(current.piece.heard)
    this.startNext(true)
  }

  private settle(): void {
    if (this.current || this.queue.length > 0) {
      return
    }
    const waiters = this.drainWaiters
    this.drainWaiters = []
    waiters.forEach((resolve) => resolve())
  }
}

/** `speaker`: behaves like a browser voice on loudspeakers (cannot pause, its sound is not
 *  cancelled from the microphone), for barge-in tests. */
export function createSilentTtsEngine({ speaker = false } = {}): TtsEngine {
  return {
    id: speaker ? 'silent-speaker' : 'silent',
    echoCancellable: !speaker,
    gapless: true,
    pausable: !speaker,
    availability: async () => ({ ok: true }),
    voices: async (lang) => [
      {
        id: 'silent',
        label: translate('components.voiceMode.speech.engine.silent', 'Captions only'),
        lang,
        natural: false,
        processing: 'on-device'
      }
    ],
    async open({ rate, events }) {
      installSpokenHook()
      return new SilentSpeaker(rate, events)
    }
  }
}
