import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TtsEvents } from '../../contracts-speech'
import {
  SYNTHESIS_WATCHDOG,
  SpeechSynthesisSpeaker,
  type SynthesisPort,
  type UtteranceHandlers
} from './speech-synthesis-speaker'

// A replay of Chrome's network voice (Google UK English Male): it fetches audio before `start`, and a
// cancel() sent while it fetches does not stop it from starting later. Cancel does stop whatever is
// already playing. The test counts the voices audible at once.
type Utterance = {
  text: string
  voice: string | null
  handlers: UtteranceHandlers
  state: 'fetching' | 'playing' | 'stopped'
}

function networkPort(startDelayMs: Record<string, number>) {
  const all: Utterance[] = []
  let maxAudible = 0
  const audible = (): Utterance[] => all.filter((each) => each.state === 'playing')
  const port: SynthesisPort<string> = {
    speak(text, voice, handlers) {
      const utterance: Utterance = { text, voice, handlers, state: 'fetching' }
      all.push(utterance)
      setTimeout(
        () => {
          if (utterance.state !== 'fetching') {
            return
          }
          utterance.state = 'playing'
          handlers.onstart()
          // Counted once the page has handled `start`: what keeps playing after that is heard.
          maxAudible = Math.max(maxAudible, audible().length)
          setTimeout(() => {
            if (utterance.state === 'playing') {
              utterance.state = 'stopped'
              handlers.onend()
            }
          }, 1_500)
        },
        startDelayMs[voice ?? 'default'] ?? 100
      )
    },
    cancel() {
      for (const each of all) {
        if (each.state === 'playing') {
          each.state = 'stopped'
          each.handlers.onerror('interrupted')
        }
      }
    }
  }
  return { port, all, audible, maxAudible: () => maxAudible }
}

function events(log: string[]): TtsEvents {
  return {
    onStart: () => log.push('start'),
    onIdle: () => log.push('idle'),
    onError: (error) => log.push(`error:${error.code}`)
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
})

afterEach(() => {
  vi.useRealTimers()
})

it('never lets a late network voice talk over the fallback voice (old 2.5 s allowance)', async () => {
  // Network voice starts after 3 s: past the on-device 2.5 s start watchdog.
  const net = networkPort({ google: 3_000, local: 100 })
  const log: string[] = []
  const speaker = new SpeechSynthesisSpeaker(net.port, 'google', 'local', 1, events(log))
  speaker.say('The build passed its checks.')
  await vi.advanceTimersByTimeAsync(10_000)
  expect(net.maxAudible()).toBe(1)
  expect(net.audible()).toHaveLength(0)
  expect(log.filter((entry) => entry.startsWith('error'))).toEqual([])
})

it('waits for a network voice instead of switching voices mid-reply', async () => {
  const net = networkPort({ google: 3_000, local: 100 })
  const log: string[] = []
  const speaker = new SpeechSynthesisSpeaker(
    net.port,
    'google',
    'local',
    1,
    events(log),
    SYNTHESIS_WATCHDOG.networkStartMs
  )
  speaker.say('The build passed its checks.')
  speaker.say('Nothing else needs you.')
  await vi.advanceTimersByTimeAsync(20_000)
  expect(net.all.map((each) => each.voice)).toEqual(['google', 'google'])
  expect(net.all.map((each) => each.text)).toEqual([
    'The build passed its checks.',
    'Nothing else needs you.'
  ])
  expect(net.maxAudible()).toBe(1)
  expect(log).toEqual(['start', 'idle'])
})

it('silences a cancelled reply that starts late after the user stopped it', async () => {
  const net = networkPort({ google: 3_000 })
  const speaker = new SpeechSynthesisSpeaker(
    net.port,
    'google',
    'local',
    1,
    events([]),
    SYNTHESIS_WATCHDOG.networkStartMs
  )
  speaker.say('A reply the user talks over.')
  await vi.advanceTimersByTimeAsync(500)
  speaker.cancel()
  await vi.advanceTimersByTimeAsync(5_000)
  expect(net.audible()).toHaveLength(0)
  expect(net.all).toHaveLength(1)
})
