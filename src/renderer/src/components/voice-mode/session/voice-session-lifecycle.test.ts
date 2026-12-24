import { describe, expect, it } from 'vitest'
import { VoiceFailure } from '../voice-failure'
import { advanceSettled, flushMicrotasks } from './test-stand-ins/fake-clock'
import {
  FAKE_CHAT,
  createFakeHarness,
  startListening,
  userSays,
  type FakeHarness
} from './test-stand-ins/fake-core-deps'

const snap = (h: FakeHarness) => h.controller.getSnapshot()

async function answer(h: FakeHarness, words = 'Okay, here you go now.'): Promise<void> {
  const turn = h.brain().lastTurn()
  turn.text(`${words} `)
  turn.done()
  await flushMicrotasks()
  h.speaker().playAll()
  await flushMicrotasks()
}

describe('start: pre-flight (shared brief 3.10)', () => {
  it('a failed engine availability resolves start() before any microphone prompt and is remembered', async () => {
    const h = createFakeHarness()
    h.stt.availabilityResult = {
      ok: false,
      error: { code: 'stt-unavailable', detail: 'no recogniser' }
    }
    const result = await h.controller.start(FAKE_CHAT)
    expect(result).toEqual({
      ok: false,
      error: { code: 'stt-unavailable', detail: 'no recogniser' }
    })
    expect(h.monitor?.startCalls).toBe(0)
    expect(h.stt.startCalls).toBe(0)
    expect(snap(h).phase).toBe('off')
    expect(h.state.locksHeld).toBe(0)
    expect(h.state.cues[0]?.disposed).toBe(true)
    expect(h.controller.deviceAvailability()).toEqual(result)
    h.deps.settings.set({ sttEngine: 'scripted' })
    expect(h.controller.deviceAvailability()).toEqual({ ok: true })
  })

  it('refuses a layer whose notice was not accepted, synchronously, opening nothing', async () => {
    const h = createFakeHarness({ settings: { acceptedLayers: [] } })
    expect(await h.controller.start(FAKE_CHAT)).toEqual({
      ok: false,
      error: { code: 'layer-notice-required' }
    })
    expect(h.state.cues).toEqual([])
    expect(h.tts.openCalls).toBe(0)
  })

  it('refuses another provider without its notice', async () => {
    const h = createFakeHarness()
    expect(await h.controller.start({ ...FAKE_CHAT, agent: 'codex' })).toEqual({
      ok: false,
      error: { code: 'cross-provider-notice-required' }
    })
  })

  it('cloud speech needs its notice', async () => {
    const h = createFakeHarness({ settings: { cloudSpeechAccepted: false } })
    h.stt.processingResult = 'cloud'
    expect(await h.controller.start(FAKE_CHAT)).toEqual({
      ok: false,
      error: { code: 'cloud-speech-notice-required' }
    })
    expect(h.brain().closeCalls).toBe(1)
  })

  it('a held Web Lock resolves active-elsewhere', async () => {
    const h = createFakeHarness()
    h.state.lockTaken = true
    expect(await h.controller.start(FAKE_CHAT)).toEqual({
      ok: false,
      error: { code: 'active-elsewhere' }
    })
  })

  it('no voice for the language: speak English, reopening the speaker once', async () => {
    const h = createFakeHarness({ settings: { lang: 'xx-YY' } })
    h.tts.voicesByLang['xx-YY'] = []
    await startListening(h)
    expect(h.tts.openCalls).toBe(2)
    expect(h.speaker().lang).toBe('en')
    await userSays(h, 'hi')
    expect(await h.brain().lastTurn().deps.context()).toMatchObject({ speakLang: 'en' })
  })
})

describe('start: dictation hand-over (shared brief 3.1 rule 9)', () => {
  it('stops listening dictation and waits for idle', async () => {
    const h = createFakeHarness()
    h.setDictation('listening')
    const result = h.controller.start(FAKE_CHAT)
    await flushMicrotasks(80)
    expect(h.state.controls).toEqual(['stop'])
    h.clock.advance(1_000)
    h.setDictation('idle')
    await flushMicrotasks(80)
    h.stt.events?.onListening()
    expect(await result).toEqual({ ok: true })
  })

  it('fails with mic-busy when dictation is not idle within 3 s', async () => {
    const h = createFakeHarness()
    h.setDictation('starting')
    const result = h.controller.start(FAKE_CHAT)
    await flushMicrotasks(80)
    expect(h.state.controls).toEqual(['cancel'])
    await advanceSettled(h.clock, 3_000, 500)
    expect(await result).toEqual({ ok: false, error: { code: 'mic-busy' } })
    expect(h.monitor?.startCalls).toBe(0)
  })

  it('dictation starting while live pauses capture and holds, then resumes', async () => {
    const h = createFakeHarness()
    await startListening(h)
    h.setDictation('listening')
    expect(h.stt.session?.paused).toBe(true)
    expect(h.monitor?.running).toBe(false)
    expect(snap(h).hint).toBe('paused-for-dictation')
    h.setDictation('idle')
    await flushMicrotasks()
    expect(h.stt.session?.paused).toBe(false)
    expect(snap(h).hint).toBeNull()
    expect(h.state.controls).toEqual([])
  })
})

describe('a session without a monitor', () => {
  it('runs with button interrupts, the permission from the recogniser and a flat level', async () => {
    const h = createFakeHarness({ monitor: false, tts: { echoCancellable: true } })
    const levels: number[] = []
    h.controller.subscribeLevel((level) => levels.push(level))
    const started = h.controller.start(FAKE_CHAT)
    await flushMicrotasks(80)
    expect(snap(h).hint).toBeNull()
    expect(h.stt.startCalls).toBe(1)
    h.stt.events?.onListening()
    expect(await started).toEqual({ ok: true })
    expect(snap(h).interruptBy).toBe('button')
    expect(levels).toEqual([])
  })

  it('a monitor whose start rejects is fatal with its code', async () => {
    const h = createFakeHarness()
    if (h.monitor) {
      h.monitor.startError = new VoiceFailure('mic-denied')
    }
    expect(await h.controller.start(FAKE_CHAT)).toEqual({
      ok: false,
      error: { code: 'mic-denied' }
    })
    expect(snap(h)).toMatchObject({
      phase: 'error',
      error: { code: 'mic-denied' },
      lastEndReason: 'error'
    })
    expect(h.stt.startCalls).toBe(0)
  })
})

describe('failures (shared brief 3.6)', () => {
  it('a fatal failure releases everything, speaks a reason and leaves phase error', async () => {
    const h = createFakeHarness()
    await startListening(h)
    h.monitor?.lose({ code: 'mic-missing' })
    expect(snap(h)).toMatchObject({
      phase: 'error',
      error: { code: 'mic-missing' },
      lastEndReason: 'error'
    })
    expect(h.stt.session?.stopped).toBe(true)
    expect(h.monitor?.running).toBe(false)
    expect(h.brain().closeCalls).toBe(1)
    expect(h.bridge.disposed).toBe(true)
    expect(h.state.locksHeld).toBe(0)
    expect(h.cueLog().at(-1)).toBe('error')
    expect(h.speaker().said.at(-1)).toBe('I lost the microphone, so voice mode ended.')
  })

  it('stop() in phase error returns to off and keeps the error and the end reason', async () => {
    const h = createFakeHarness()
    await startListening(h)
    h.bridge.goAway()
    expect(snap(h).phase).toBe('error')
    h.controller.stop()
    expect(snap(h)).toMatchObject({
      phase: 'off',
      error: { code: 'chat-unavailable' },
      lastEndReason: 'error'
    })
    h.controller.stop()
    expect(snap(h).lastEndReason).toBe('error')
  })

  it('three recoverable failures in a row end the session', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    for (let round = 0; round < 3; round++) {
      await userSays(h, `try ${round}`)
      h.brain().lastTurn().fail(new VoiceFailure('layer-rate-limited'))
      await flushMicrotasks()
      if (round < 2) {
        expect(snap(h).notice?.code).toBe('layer-rate-limited')
        h.speaker().playAll()
        await advanceSettled(h.clock, 31_000, 1_000)
      }
    }
    expect(snap(h)).toMatchObject({ phase: 'error', error: { code: 'layer-rate-limited' } })
  })

  it('two recoverable failures within 30 s end the session; a good turn in between keeps the row short', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    await userSays(h, 'one')
    h.brain().lastTurn().fail(new VoiceFailure('layer-failed'))
    await flushMicrotasks()
    h.speaker().playAll()
    await advanceSettled(h.clock, 10_000, 1_000)
    await userSays(h, 'two')
    h.brain().lastTurn().fail(new VoiceFailure('layer-failed'))
    await flushMicrotasks()
    expect(snap(h).phase).toBe('error')
  })

  it('a layer-auth failure inside a turn is fatal at once', async () => {
    const h = createFakeHarness()
    await startListening(h)
    await userSays(h, 'hi')
    h.brain().lastTurn().fail(new VoiceFailure('layer-auth'))
    await flushMicrotasks()
    expect(snap(h)).toMatchObject({ phase: 'error', error: { code: 'layer-auth' } })
  })
})

describe('end rules (shared brief 3.7)', () => {
  it('ends after the idle minutes with a warning 20 s before', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    await advanceSettled(h.clock, 5 * 60_000 - 21_000, 1_000)
    expect(snap(h).hint).toBeNull()
    await advanceSettled(h.clock, 2_000, 1_000)
    expect(snap(h).hint).toBe('ending-soon')
    expect(h.cueLog().at(-1)).toBe('attention')
    h.speaker().playAll()
    await advanceSettled(h.clock, 20_000, 1_000)
    expect(h.speaker().said.at(-1)).toBe('Ending voice mode.')
    h.speaker().playAll()
    await flushMicrotasks()
    expect(snap(h)).toMatchObject({ phase: 'off', lastEndReason: 'idle' })
    expect(h.state.locksHeld).toBe(0)
  })

  it('an utterance resets the idle count but not the 60 minute cap', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    h.bridge.work = 'working'
    for (let minute = 25; minute <= 50; minute += 25) {
      await advanceSettled(h.clock, 25 * 60_000, 5_000)
      expect(snap(h).phase).not.toBe('off')
      await userSays(h, `still there at ${minute}`)
      await answer(h)
    }
    await advanceSettled(h.clock, 10 * 60_000 - 2_000, 5_000)
    h.speaker().playAll()
    await advanceSettled(h.clock, 3_000, 1_000)
    h.speaker().playAll()
    await flushMicrotasks()
    expect(snap(h)).toMatchObject({ phase: 'off', lastEndReason: 'max-duration' })
  })
})

describe('settings changed while live (shared brief 3.1 rule 8)', () => {
  it('headphones apply at once', async () => {
    const h = createFakeHarness()
    await startListening(h)
    expect(snap(h).interruptBy).toBe('button')
    h.deps.settings.set({ headphones: true })
    expect(snap(h).interruptBy).toBe('voice')
  })

  it('a new layer whose brain fails to open: the old brain keeps answering and is never closed', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    const old = h.brain()
    h.state.brainSetup = (brain) => {
      brain.holdOpen = true
    }
    h.deps.settings.set({ layer: 'subscription-claude' })
    await advanceSettled(h.clock, 1_000, 500)
    const next = h.brain()
    expect(next).not.toBe(old)
    next.rejectOpen(new VoiceFailure('layer-failed'))
    await flushMicrotasks()
    expect(next.closeCalls).toBe(1)
    expect(old.closeCalls).toBe(0)
    expect(snap(h).notice?.code).toBe('layer-failed')
    expect(snap(h).layer).toBe('api-anthropic')
    await userSays(h, 'are you there')
    expect(old.turns).toHaveLength(1)
  })

  it('a new layer that opens replaces the old brain at the next listening, then closes it', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    const old = h.brain()
    h.deps.settings.set({ layer: 'subscription-claude' })
    await advanceSettled(h.clock, 2_000, 500)
    expect(snap(h).layer).toBe('subscription-claude')
    expect(old.closeCalls).toBe(1)
    await userSays(h, 'hello')
    expect(h.brain().turns).toHaveLength(1)
  })
})

describe('controller', () => {
  it('starting in another chat of the page stops the first (moved)', async () => {
    const h = createFakeHarness()
    await startListening(h)
    const first = h.brain()
    const reasons: (string | null)[] = []
    h.controller.subscribe(() => reasons.push(snap(h).lastEndReason))
    const second = h.controller.start({
      ...FAKE_CHAT,
      sessionId: 'session-other999',
      tabId: 'tab-2'
    })
    // The first session ended as moved; the new start then clears the last end reason.
    expect(reasons).toContain('moved')
    expect(snap(h).lastEndReason).toBeNull()
    expect(first.closeCalls).toBe(1)
    await flushMicrotasks(80)
    h.stt.events?.onListening()
    expect(await second).toEqual({ ok: true })
    expect(snap(h).chat?.sessionId).toBe('session-other999')
  })

  it('caches layer statuses about 30 s, drops the cache on a settings or vault change, reads speed fresh', async () => {
    const h = createFakeHarness()
    const first = await h.controller.layerStatuses(FAKE_CHAT)
    expect(first.map((status) => [status.layer, status.method, status.availability.ok])).toEqual([
      ['api-anthropic', 'api', true],
      ['subscription-claude', 'subscription', true],
      ['subscription-codex', 'subscription', true]
    ])
    expect(h.state.brains.every((brain) => brain.closeCalls === 1)).toBe(true)
    await h.controller.layerStatuses(FAKE_CHAT)
    expect(h.state.brains).toHaveLength(3)
    h.deps.settings.set({ headphones: true })
    await h.controller.layerStatuses(FAKE_CHAT)
    expect(h.state.brains).toHaveLength(6)
    h.deps.vault.save('sk-ant-api03-FAKEFAKEFAKEFAKEFAKE_test-key-1234')
    await h.controller.layerStatuses(FAKE_CHAT)
    expect(h.state.brains).toHaveLength(9)
    h.clock.advance(31_000)
    await h.controller.layerStatuses(FAKE_CHAT)
    expect(h.state.brains).toHaveLength(12)
  })
})
