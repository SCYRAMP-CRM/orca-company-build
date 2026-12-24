// Regression tests for review findings in the turn loop and the action gate's speech checks.
import { describe, expect, it } from 'vitest'
import type { VoiceAction } from '../contracts'
import { advanceSettled, flushMicrotasks } from './test-stand-ins/fake-clock'
import {
  FAKE_CHAT,
  createFakeHarness,
  startListening,
  userSays,
  type FakeHarness
} from './test-stand-ins/fake-core-deps'
import { approvalRequest } from './test-stand-ins/fake-bridge'

const SEND: VoiceAction = { type: 'send_to_agent', text: 'run the tests', delivery: 'queue' }
const snap = (h: FakeHarness) => h.controller.getSnapshot()
const READOUT = 'The agent asks for permission.'

describe('who is speaking when an action runs (3.4 rule 4)', () => {
  it('MAJ-4: an utterance whose own start was stamped at its speech end may still act', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    h.clock.advance(1_000)
    // One result: the recogniser reports the start and the words together.
    await userSays(h, 'tell it to run the tests', 0)
    const result = h.brain().lastTurn().action(SEND)
    await advanceSettled(h.clock, 1_300)
    expect(await result).toMatchObject({ ok: true })
  })

  it('MAJ-6: a turn re-sent after wordless speech aborted it may still act', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    await userSays(h, 'tell it to run the tests')
    h.clock.advance(300)
    h.stt.events?.onSpeechStart()
    await flushMicrotasks()
    h.clock.advance(400)
    h.stt.events?.onSpeechEnd()
    await flushMicrotasks()
    const resent = h.brain().lastTurn()
    expect(resent.input).toEqual({
      kind: 'user',
      text: 'tell it to run the tests',
      replacesAbortedTurn: true
    })
    const result = resent.action(SEND)
    await advanceSettled(h.clock, 1_300)
    expect(await result).toMatchObject({ ok: true })
  })

  it('MAJ-5/12/18: in button mode the monitor hearing the assistant is not the user speaking', async () => {
    const h = createFakeHarness()
    await startListening(h)
    expect(snap(h).interruptBy).toBe('button')
    h.clock.advance(2_000)
    await userSays(h, 'tell it to run the tests')
    const turn = h.brain().lastTurn()
    turn.text("I'll ask it to run the tests. ")
    await flushMicrotasks()
    h.speaker().start()
    h.clock.advance(1_200)
    h.monitor?.speakFor(400)
    await flushMicrotasks()
    expect(snap(h).hint).not.toBe('not-heard')
    const result = turn.action(SEND)
    await advanceSettled(h.clock, 1_300)
    expect(await result).toMatchObject({ ok: true })
  })
})

describe('waiting utterances and interrupts', () => {
  it('MAJ-14: an interrupt answers the utterance that waited for the cut reply', async () => {
    const h = createFakeHarness({ monitor: false, settings: { headphones: true } })
    await startListening(h)
    await userSays(h, 'tell me about the tests')
    const first = h.brain().lastTurn()
    first.text('The tests are fine. ')
    await flushMicrotasks()
    h.speaker().start()
    await userSays(h, 'and the linter too')
    h.controller.interrupt()
    await flushMicrotasks()
    expect(h.brain().turns).toHaveLength(2)
    expect(h.brain().lastTurn().input).toEqual({ kind: 'user', text: 'and the linter too' })
    expect(snap(h).phase).toBe('thinking')
  })

  it('MAJ-23: an interrupt while an utterance is held drops it and returns to listening', async () => {
    const h = createFakeHarness({ monitor: false })
    h.state.brainSetup = (brain) => {
      brain.holdOpen = true
    }
    await startListening(h)
    await userSays(h, 'hello there')
    expect(snap(h).phase).toBe('thinking')
    h.controller.interrupt()
    await flushMicrotasks()
    expect(snap(h).phase).toBe('listening')
    h.brain().resolveOpen()
    await flushMicrotasks()
    expect(h.brain().turns).toHaveLength(0)
  })
})

describe('request readouts that were not heard', () => {
  it('MAJ-11: a readout cut short is read out again after the next turn', async () => {
    const h = createFakeHarness()
    h.bridge.request = approvalRequest()
    await startListening(h)
    expect(h.speaker().queue[0]).toBe(READOUT)
    h.speaker().start()
    h.controller.interrupt()
    await flushMicrotasks()
    expect(snap(h).phase).toBe('listening')
    h.clock.advance(1_000)
    await userSays(h, 'what was that')
    const turn = h.brain().lastTurn()
    turn.text('Let me read it again. ')
    turn.done()
    await flushMicrotasks()
    h.speaker().playAll()
    await flushMicrotasks()
    expect(h.speaker().said.filter((piece) => piece === READOUT)).toHaveLength(2)
  })

  it('MAJ-15/21: a readout whose speech failed is not presented, and listening reopens', async () => {
    const h = createFakeHarness()
    h.bridge.request = approvalRequest()
    await startListening(h)
    h.speaker().start()
    h.speaker().events.onError({ code: 'tts-failed' })
    await advanceSettled(h.clock, 1_000)
    expect(h.stt.session?.gated ?? false).toBe(false)
    await userSays(h, 'yes allow it')
    const result = h.brain().lastTurn().action({
      type: 'answer_approval',
      requestId: 'req-1',
      decision: 'allow'
    })
    await advanceSettled(h.clock, 1_300)
    expect(await result).toMatchObject({ ok: false, refusal: 'not-read-out' })
    expect(h.bridge.approvals).toEqual([])
  })
})

describe('end rules (3.7)', () => {
  it('MAJ-13: work that outlasted the idle minutes does not end the session when it finishes', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    h.bridge.work = 'working'
    await advanceSettled(h.clock, 8 * 60_000, 1_000)
    expect(snap(h).phase).toBe('listening')
    h.bridge.work = 'idle'
    await advanceSettled(h.clock, 2_000, 1_000)
    expect(snap(h).hint).toBeNull()
    expect(snap(h).phase).not.toBe('off')
    await advanceSettled(h.clock, 5 * 60_000, 1_000)
    expect(snap(h).hint).toBe('ending-soon')
  })
})

describe('start (3.1 rule 7)', () => {
  it('MAJ-17: mute pressed while starting keeps capture closed and the pill muted', async () => {
    const h = createFakeHarness()
    const result = h.controller.start(FAKE_CHAT)
    h.controller.setMuted(true)
    await flushMicrotasks(80)
    h.stt.events?.onListening()
    expect((await result).ok).toBe(true)
    await flushMicrotasks()
    expect(h.stt.session?.paused).toBe(true)
    expect(h.monitor?.running).toBe(false)
    expect(snap(h).muted).toBe(true)
  })
})

describe('speak language (3.1 rule 7)', () => {
  const remote = {
    id: 'remote',
    label: 'Online',
    lang: 'en-IN',
    natural: true,
    processing: 'cloud'
  } as const
  const local = {
    id: 'local',
    label: 'Local',
    lang: 'en-IN',
    natural: false,
    processing: 'on-device'
  } as const

  it('checks the selected voice, not the first recommendation', async () => {
    const h = createFakeHarness({ settings: { cloudSpeechAccepted: false } })
    h.tts.voicesByLang['en-IN'] = [remote, local]
    await startListening(h)
    expect(snap(h).phase).toBe('listening')
    h.controller.stop()
    h.deps.settings.set({ ttsVoiceId: remote.id })
    h.tts.voicesByLang['en-IN'] = [local, remote]
    expect(await h.controller.start(FAKE_CHAT)).toEqual({
      ok: false,
      error: { code: 'cloud-speech-notice-required' }
    })
  })

  it.each(['cloud', 'unknown'] as const)(
    'keeps the current speaker until %s speech is accepted',
    async (processing) => {
      const h = createFakeHarness({ settings: { cloudSpeechAccepted: false } })
      h.tts.voicesByLang['hi-IN'] = [{ ...remote, lang: 'hi-IN', processing }]
      await startListening(h)
      const before = h.speaker()
      h.deps.settings.set({ lang: 'hi-IN', ttsVoiceId: remote.id })
      await advanceSettled(h.clock, 1_000)
      expect(snap(h).notice?.code).toBe('cloud-speech-notice-required')
      expect(h.speaker()).toBe(before)
      expect(before.disposed).toBe(false)
      h.deps.settings.set({ cloudSpeechAccepted: true })
      await advanceSettled(h.clock, 1_000)
      expect(h.speaker().lang).toBe('hi-IN')
      expect(before.disposed).toBe(true)
      expect(snap(h).notice).toBeNull()
      h.deps.settings.set({ cloudSpeechAccepted: false })
      expect(snap(h).phase).toBe('off')
      expect(h.speaker().disposed).toBe(true)
      expect(h.stt.session?.stopped).toBe(true)
    }
  )

  it('MAJ-20: a language with only cloud voices speaks English when no voice was chosen', async () => {
    const h = createFakeHarness({ monitor: false, settings: { lang: 'hi-IN' } })
    h.tts.voicesByLang['hi-IN'] = [
      { id: 'cloud-hi', label: 'Cloud Hindi', lang: 'hi-IN', natural: true, processing: 'cloud' }
    ]
    await startListening(h)
    expect(h.speaker().lang).toBe('en')
  })
})
