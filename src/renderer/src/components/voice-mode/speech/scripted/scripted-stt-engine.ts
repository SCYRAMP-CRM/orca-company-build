// STT engine `scripted`, for automated tests: utterances come from
// `window.__orcaVoiceTest.say(text, options)`. It exists only while the test flag is set.
import type { SttEngine, SttEvents, SttSession } from '../../contracts-speech'
import { speechNow } from '../speech-clock'

export type ScriptedSayOptions = {
  /** Interim texts delivered before the utterance, in order. */
  partials?: string[]
  /** Length of the synthetic speech: partials are spread over it and the utterance arrives at
   *  its end. 0 (the default) delivers everything at once. */
  durationMs?: number
}

export type ScriptedSttState = 'none' | 'listening' | 'paused' | 'gated' | 'stopped'

export type VoiceTestSttHooks = {
  /** False when nothing is listening (no session, paused, gated): the words were dropped. */
  say(text: string, options?: ScriptedSayOptions): boolean
  /** Speech that gives no words. */
  noise(durationMs?: number): boolean
  sttState(): ScriptedSttState
}

export const VOICE_TEST_GLOBAL = '__orcaVoiceTest'

class ScriptedSession implements SttSession {
  private paused = false
  private gated = false
  private stopped = false
  private speaking: { timers: ReturnType<typeof setTimeout>[] } | null = null

  constructor(private readonly events: SttEvents) {}

  get state(): ScriptedSttState {
    if (this.stopped) {
      return 'stopped'
    }
    if (this.paused) {
      return 'paused'
    }
    return this.gated ? 'gated' : 'listening'
  }

  say(text: string, options: ScriptedSayOptions = {}): boolean {
    if (this.state !== 'listening') {
      return false
    }
    this.interrupt()
    const startedAtMs = speechNow()
    this.events.onSpeechStart()
    const partials = options.partials ?? []
    const durationMs = Math.max(0, options.durationMs ?? 0)
    if (durationMs === 0) {
      partials.forEach((partial) => this.events.onPartial(partial))
      this.events.onUtterance(text, { startedAtMs, speechEndedAtMs: speechNow() })
      return true
    }
    const steps = [...partials, null]
    const timers = steps.map((partial, index) =>
      setTimeout(
        () => {
          if (partial !== null) {
            this.events.onPartial(partial)
            return
          }
          this.speaking = null
          this.events.onUtterance(text, { startedAtMs, speechEndedAtMs: speechNow() })
        },
        Math.round((durationMs * (index + 1)) / steps.length)
      )
    )
    this.speaking = { timers }
    return true
  }

  noise(durationMs = 0): boolean {
    if (this.state !== 'listening') {
      return false
    }
    this.interrupt()
    this.events.onSpeechStart()
    const timer = setTimeout(() => {
      this.speaking = null
      this.events.onSpeechEnd()
    }, durationMs)
    this.speaking = { timers: [timer] }
    return true
  }

  pause(): void {
    this.paused = true
    this.interrupt()
  }

  resume(): void {
    if (this.paused && !this.stopped) {
      this.paused = false
      if (!this.gated) {
        this.events.onListening()
      }
    }
  }

  gate(gated: boolean): void {
    if (gated === this.gated || this.stopped) {
      return
    }
    this.gated = gated
    if (gated) {
      this.interrupt()
    } else if (!this.paused) {
      this.events.onListening()
    }
  }

  stop(): void {
    this.stopped = true
    this.speaking?.timers.forEach(clearTimeout)
    this.speaking = null
  }

  private interrupt(): void {
    if (!this.speaking) {
      return
    }
    this.speaking.timers.forEach(clearTimeout)
    this.speaking = null
    if (!this.stopped) {
      this.events.onSpeechEnd()
    }
  }
}

let activeSession: ScriptedSession | null = null

function installHooks(): void {
  if (typeof window === 'undefined') {
    return
  }
  const existing: unknown = Reflect.get(window, VOICE_TEST_GLOBAL)
  const hooks: VoiceTestSttHooks = {
    say: (text, options) => activeSession?.say(text, options) ?? false,
    noise: (durationMs) => activeSession?.noise(durationMs) ?? false,
    sttState: () => activeSession?.state ?? 'none'
  }
  Reflect.set(
    window,
    VOICE_TEST_GLOBAL,
    typeof existing === 'object' && existing !== null ? Object.assign(existing, hooks) : hooks
  )
}

export function createScriptedSttEngine(): SttEngine {
  return {
    id: 'scripted',
    echoSafe: false,
    availability: async () => ({ ok: true }),
    processing: async () => 'on-device',
    async start({ events }) {
      installHooks()
      activeSession?.stop()
      const session = new ScriptedSession(events)
      activeSession = session
      setTimeout(() => {
        if (activeSession === session && session.state === 'listening') {
          events.onListening()
        }
      }, 0)
      return session
    }
  }
}
