// The microphone monitor stand-in: the test says when the user's voice reaches it.
import type { VoiceError } from '../../contracts'
import type { MicMonitor } from '../../contracts-speech'
import type { VoiceFailure } from '../../voice-failure'
import type { FakeClock } from './fake-clock'

export type FakeMicMonitor = MicMonitor & {
  running: boolean
  startCalls: number
  stopCalls: number
  startError: VoiceFailure | null
  /** The user speaks for `ms`: each listener fires when its threshold is reached. */
  speakFor(ms: number): void
  quiet(): void
  level(value: number): void
  lose(error: VoiceError): void
}

export function createFakeMicMonitor(clock: FakeClock): FakeMicMonitor {
  const speech: { minMs: number; run: () => void }[] = []
  const levels = new Set<(level: number) => void>()
  const lost = new Set<(error: VoiceError) => void>()
  let speaking = false
  let lastSpeech = 0
  let runStart = 0
  let firedTo = 0
  const monitor: FakeMicMonitor = {
    running: false,
    startCalls: 0,
    stopCalls: 0,
    startError: null,
    async start() {
      monitor.startCalls += 1
      if (monitor.startError) {
        throw monitor.startError
      }
      monitor.running = true
    },
    stop() {
      monitor.stopCalls += 1
      monitor.running = false
    },
    subscribeLevel(listener) {
      levels.add(listener)
      return () => levels.delete(listener)
    },
    subscribeSpeech(run, { minMs }) {
      const entry = { minMs, run }
      speech.push(entry)
      return () => speech.splice(speech.indexOf(entry), 1)
    },
    subscribeLost(listener) {
      lost.add(listener)
      return () => lost.delete(listener)
    },
    speaking: () => speaking,
    lastSpeechAtMs: () => lastSpeech,
    speakFor(ms) {
      if (!speaking) {
        speaking = true
        runStart = clock.now()
        firedTo = 0
      }
      const target = clock.now() - runStart + ms
      const due = speech.filter((entry) => entry.minMs > firedTo && entry.minMs <= target)
      due.sort((a, b) => a.minMs - b.minMs)
      for (const entry of due) {
        clock.set(runStart + entry.minMs)
        lastSpeech = clock.now()
        entry.run()
      }
      firedTo = Math.max(firedTo, target)
      clock.set(runStart + target)
      lastSpeech = clock.now()
    },
    quiet() {
      speaking = false
      lastSpeech = clock.now()
    },
    level(value) {
      levels.forEach((listener) => listener(value))
    },
    lose(error) {
      lost.forEach((listener) => listener(error))
    }
  }
  return monitor
}
