import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VOICE_MODE_STORAGE_KEYS } from '../../contracts'
import type { SttEvents } from '../../contracts-speech'
import { getSttEngine, getTtsEngine, listSttEngines, listTtsEngines } from '../speech-engines'
import { VOICE_TEST_GLOBAL, type VoiceTestSttHooks } from './scripted-stt-engine'

function memoryStorage(): Storage {
  const values = new Map<string, string>()
  return {
    get length() {
      return values.size
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key)
    },
    setItem: (key, value) => {
      values.set(key, value)
    }
  }
}

function isHooks(value: unknown): value is VoiceTestSttHooks {
  return typeof value === 'object' && value !== null && 'say' in value && 'sttState' in value
}

let session: Storage
let local: Storage
let page: Record<string, unknown>

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  session = memoryStorage()
  local = memoryStorage()
  page = {}
  vi.stubGlobal('sessionStorage', session)
  vi.stubGlobal('localStorage', local)
  vi.stubGlobal('window', page)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('flag-gated engines', () => {
  it('has no scripted engine without the session test flag', () => {
    expect(getSttEngine('scripted')).toBeNull()
    expect(listSttEngines().map((engine) => engine.id)).toEqual(['web-speech', 'owner-voice'])
    // A flag in localStorage does not count: the test flag lives in session storage only.
    local.setItem(VOICE_MODE_STORAGE_KEYS.testHooks, '1')
    expect(getSttEngine('scripted')).toBeNull()
    session.setItem(VOICE_MODE_STORAGE_KEYS.testHooks, '1')
    expect(getSttEngine('scripted')?.id).toBe('scripted')
    expect(listSttEngines().map((engine) => engine.id)).toEqual([
      'web-speech',
      'owner-voice',
      'scripted'
    ])
  })

  it('returns real engines whatever the platform, null only for unknown ids or flags off', () => {
    expect(getSttEngine('web-speech')?.id).toBe('web-speech')
    expect(getSttEngine('nope')).toBeNull()
    expect(getTtsEngine('neural')).toBeNull()
    expect(listTtsEngines().map((engine) => engine.id)).toEqual(['speech-synthesis'])
    local.setItem(VOICE_MODE_STORAGE_KEYS.neuralTts, '1')
    expect(getTtsEngine('neural')?.id).toBe('neural')
    expect(listTtsEngines().map((engine) => engine.id)).toEqual(['neural', 'speech-synthesis'])
  })
})

describe('scripted engine', () => {
  it('delivers what the test says, and drops it while gated or paused', async () => {
    session.setItem(VOICE_MODE_STORAGE_KEYS.testHooks, '1')
    const engine = getSttEngine('scripted')
    const log: string[] = []
    const events: SttEvents = {
      onListening: () => log.push('listening'),
      onSpeechStart: () => log.push('speech-start'),
      onPartial: (text) => log.push(`partial:${text}`),
      onUtterance: (text, timing) =>
        log.push(`utterance:${text}:${timing.speechEndedAtMs - timing.startedAtMs}`),
      onSpeechEnd: () => log.push('speech-end'),
      onError: (error) => log.push(`error:${error.code}`)
    }
    if (!engine) {
      throw new Error('scripted engine missing')
    }
    expect(await engine.processing('en-US')).toBe('on-device')
    const stt = await engine.start({ lang: 'en-US', events })
    await vi.advanceTimersByTimeAsync(0)
    const hooks = page[VOICE_TEST_GLOBAL]
    if (!isHooks(hooks)) {
      throw new Error('test hooks not installed')
    }
    expect(hooks.sttState()).toBe('listening')
    expect(hooks.say('yes allow it', { partials: ['yes', 'yes allow'], durationMs: 900 })).toBe(
      true
    )
    await vi.advanceTimersByTimeAsync(900)
    stt.gate(true)
    expect(hooks.say('dropped')).toBe(false)
    stt.gate(false)
    stt.pause()
    expect(hooks.noise()).toBe(false)
    stt.resume()
    expect(hooks.noise(100)).toBe(true)
    await vi.advanceTimersByTimeAsync(100)
    expect(log).toEqual([
      'listening',
      'speech-start',
      'partial:yes',
      'partial:yes allow',
      'utterance:yes allow it:900',
      'listening',
      'listening',
      'speech-start',
      'speech-end'
    ])
    stt.stop()
    expect(hooks.sttState()).toBe('stopped')
  })
})
