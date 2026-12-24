import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushMicrotasks } from '../../session/test-stand-ins/fake-clock'
import {
  FAKE_CHAT,
  createFakeHarness,
  startListening
} from '../../session/test-stand-ins/fake-core-deps'
import { createMemoryVoiceStorage } from '../../session/voice-local-storage'
import { decodeOwnerProfile, ownerProfileValue, saveOwnerProfile } from './owner-profile'
import { ownerEngine } from './owner-engine'
import { startOwnerSession } from './owner-session'

beforeEach(() => {
  const storage = createMemoryVoiceStorage()
  vi.stubGlobal('localStorage', {
    getItem: storage.read,
    setItem: storage.write,
    removeItem: storage.remove
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function start() {
  const harness = createFakeHarness({ settings: { sttEngine: ownerEngine.id, headphones: true } })
  vi.spyOn(performance, 'now').mockImplementation(harness.clock.now)
  let feed: (samples: Float32Array) => void = () => {
    throw new Error('not listening')
  }
  const verdict = Promise.withResolvers<string | null>()
  const pending = Promise.withResolvers<void>()
  harness.deps.speech.getSttEngine = () => ({
    ...ownerEngine,
    availability: async () => ({ ok: true }),
    async start({ events }) {
      return startOwnerSession(
        events,
        async (_signal, frame) => {
          feed = frame
        },
        () => ({
          ready: async () => {},
          recognize: () => {
            pending.resolve()
            return verdict.promise
          },
          close: () => {}
        })
      )
    }
  })
  const result = await harness.controller.start(FAKE_CHAT)
  const speak = async (): Promise<void> => {
    for (let i = 0; i < 60; i++) {
      feed(new Float32Array(800).fill(i < 45 ? 0.08 : 0))
    }
    await pending.promise
  }
  return { harness, verdict, speak, result }
}

function enroll(): void {
  const vector = Array.from({ length: 192 }, () => 0)
  vector[0] = 1
  saveOwnerProfile(vector)
}

it('fails closed without a valid profile and after deletion', async () => {
  expect((await start()).result).toEqual({ ok: false, error: { code: 'owner-profile-required' } })
  enroll()
  const raw = ownerProfileValue()
  expect(decodeOwnerProfile(raw)?.length).toBe(192)
  expect(decodeOwnerProfile(raw?.replace('"version":1', '"version":2') ?? null)).toBeNull()
  saveOwnerProfile(null)
  expect((await start()).result).toEqual({ ok: false, error: { code: 'owner-profile-required' } })
})

it('ends an unfiltered recognizer immediately when verification is selected elsewhere', async () => {
  const harness = createFakeHarness()
  const resolve = harness.deps.speech.getSttEngine
  harness.deps.speech.getSttEngine = (id) => (id === ownerEngine.id ? ownerEngine : resolve(id))
  await startListening(harness)
  const late = harness.stt.events
  harness.deps.settings.set({ sttEngine: ownerEngine.id })
  late?.onUtterance('allow that request', { startedAtMs: 12000, speechEndedAtMs: 14000 })
  expect(harness.controller.getSnapshot().phase).toBe('off')
  expect(harness.brain().turns).toHaveLength(0)
})

it.each(['stop', 'mute', 'reset', 'dictation', 'reject', 'accept'])(
  'only a current verified result reaches the session (%s)',
  async (action) => {
    enroll()
    const { harness, verdict, speak, result } = await start()
    expect(result.ok).toBe(true)
    const { controller } = harness
    expect(controller.getSnapshot().interruptBy).toBe('button')
    harness.clock.advance(1000)
    await speak()
    expect(harness.brain().turns).toHaveLength(0)
    if (action === 'stop') {
      controller.stop()
    }
    if (action === 'mute') {
      controller.setMuted(true)
      controller.setMuted(false)
    }
    if (action === 'dictation') {
      harness.setDictation('listening')
      harness.setDictation('idle')
    }
    if (action === 'reset') {
      saveOwnerProfile(null)
    }
    verdict.resolve(action === 'reject' ? null : 'allow that request')
    await flushMicrotasks()
    expect(controller.getSnapshot().userCaption).toBe(
      action === 'accept' ? 'allow that request' : ''
    )
    expect(harness.brain().turns).toHaveLength(action === 'accept' ? 1 : 0)
    controller.stop()
  }
)
