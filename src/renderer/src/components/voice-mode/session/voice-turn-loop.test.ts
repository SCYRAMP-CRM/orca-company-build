import { describe, expect, it } from 'vitest'
import { advanceSettled, flushMicrotasks } from './test-stand-ins/fake-clock'
import {
  createFakeHarness,
  startListening,
  userSays,
  type FakeHarness
} from './test-stand-ins/fake-core-deps'
import { approvalRequest } from './test-stand-ins/fake-bridge'
import type { FakeMicMonitor } from './test-stand-ins/fake-monitor'

const phase = (h: FakeHarness): string => h.controller.getSnapshot().phase

function monitorOf(h: FakeHarness): FakeMicMonitor {
  if (!h.monitor) {
    throw new Error('no monitor')
  }
  return h.monitor
}

describe('turn loop: a turn is one unit', () => {
  it('listen -> think -> speak -> listen, with thinking again while the brain still streams', async () => {
    const h = createFakeHarness()
    await startListening(h)
    expect(phase(h)).toBe('listening')
    expect(h.cueLog()).toEqual(['session-start'])
    await userSays(h, 'Did the tests pass?')
    expect(h.cueLog()).toEqual(['session-start', 'heard'])
    expect(phase(h)).toBe('thinking')
    const turn = h.brain().lastTurn()
    expect(turn.input).toEqual({ kind: 'user', text: 'Did the tests pass?' })
    turn.text('Yes, all 214 tests pass. ')
    await flushMicrotasks()
    expect(h.speaker().queue).toEqual(['Yes, all 214 tests pass.'])
    h.speaker().playAll()
    expect(phase(h)).toBe('thinking')
    turn.text('The billing module is done.')
    turn.done()
    await flushMicrotasks()
    h.speaker().start()
    expect(phase(h)).toBe('speaking')
    expect(h.controller.getSnapshot().lastFirstWordMs).toBe(0)
    h.speaker().playAll()
    await flushMicrotasks()
    expect(phase(h)).toBe('listening')
    expect(h.controller.getSnapshot().assistantCaption).toBe(
      'Yes, all 214 tests pass. The billing module is done.'
    )
  })

  it('caps speech at 5 sentences on a user turn and tells the brain what was heard', async () => {
    const h = createFakeHarness()
    await startListening(h)
    await userSays(h, 'Tell me everything')
    const turn = h.brain().lastTurn()
    turn.text(
      `${['one', 'two', 'three', 'four', 'five', 'six'].map((n) => `This is sentence number ${n}.`).join(' ')} `
    )
    turn.done()
    await flushMicrotasks()
    expect(h.speaker().said).toHaveLength(5)
    expect(h.brain().spoken).toEqual([h.speaker().said.join(' ')])
  })

  it('a clear denial answers only the revision that was read out, even if the model is idle', async () => {
    const h = createFakeHarness()
    h.bridge.request = approvalRequest()
    await startListening(h)
    h.speaker().playAll()
    await advanceSettled(h.clock, 500)
    await userSays(h, "No, don't allow it.")
    await advanceSettled(h.clock, 1300)
    expect(h.bridge.approvals).toEqual([
      { requestId: 'req-1', revision: 1, decision: 'deny', denyReason: "No, don't allow it." }
    ])
    expect(h.brain().turns).toHaveLength(0)
  })

  it('a later utterance waits for the current turn', async () => {
    const h = createFakeHarness({ settings: { headphones: true } })
    await startListening(h)
    await userSays(h, 'first')
    const first = h.brain().lastTurn()
    first.text('Working on it. ')
    await flushMicrotasks()
    h.speaker().start()
    await userSays(h, 'second')
    expect(h.brain().turns).toHaveLength(1)
    first.done()
    await flushMicrotasks()
    h.speaker().playAll()
    await flushMicrotasks()
    expect(h.brain().turns).toHaveLength(2)
    expect(h.brain().lastTurn().input).toEqual({ kind: 'user', text: 'second' })
  })
})

describe('turn loop: speech while thinking (shared brief 3.1 rule 4)', () => {
  it('an utterance that follows is joined to the aborted text', async () => {
    const h = createFakeHarness()
    await startListening(h)
    await userSays(h, 'run the tests')
    const aborted = h.brain().lastTurn()
    h.stt.events?.onSpeechStart()
    await flushMicrotasks()
    expect(aborted.deps.signal.aborted).toBe(true)
    expect(phase(h)).toBe('hearing')
    h.clock.advance(600)
    h.stt.events?.onUtterance('and the linter', {
      startedAtMs: h.clock.now() - 600,
      speechEndedAtMs: h.clock.now()
    })
    await flushMicrotasks()
    expect(h.brain().lastTurn().input).toEqual({
      kind: 'user',
      text: 'run the tests and the linter',
      replacesAbortedTurn: true
    })
  })

  it('speech that ends without an utterance re-sends the aborted text unchanged', async () => {
    const h = createFakeHarness()
    await startListening(h)
    await userSays(h, 'run the tests')
    h.stt.events?.onSpeechStart()
    h.stt.events?.onSpeechEnd()
    await flushMicrotasks()
    expect(h.brain().turns).toHaveLength(2)
    expect(h.brain().lastTurn().input).toEqual({
      kind: 'user',
      text: 'run the tests',
      replacesAbortedTurn: true
    })
    expect(phase(h)).toBe('thinking')
  })

  it('monitor-only sound that goes quiet re-sends after 1,000 ms of quiet', async () => {
    const h = createFakeHarness()
    const monitor = monitorOf(h)
    await startListening(h)
    await userSays(h, 'run the tests')
    monitor.speakFor(300)
    await flushMicrotasks()
    expect(h.brain().turns[0]?.deps.signal.aborted).toBe(true)
    monitor.quiet()
    h.clock.advance(900)
    monitor.level(0.01)
    expect(h.brain().turns).toHaveLength(1)
    h.clock.advance(150)
    monitor.level(0.01)
    await flushMicrotasks()
    expect(h.brain().lastTurn().input).toEqual({
      kind: 'user',
      text: 'run the tests',
      replacesAbortedTurn: true
    })
  })

  it('monitor sound the recogniser never reports is re-sent after 10 s at most', async () => {
    const h = createFakeHarness()
    const monitor = monitorOf(h)
    await startListening(h)
    await userSays(h, 'run the tests')
    monitor.speakFor(300)
    await advanceSettled(h.clock, 9_000, 500)
    expect(h.brain().turns).toHaveLength(1)
    await advanceSettled(h.clock, 1_500, 500)
    expect(h.brain().lastTurn().input).toEqual({
      kind: 'user',
      text: 'run the tests',
      replacesAbortedTurn: true
    })
  })

  it('does not abort once a chat-changing action ran', async () => {
    const h = createFakeHarness()
    await startListening(h)
    await userSays(h, 'send it')
    const turn = h.brain().lastTurn()
    const action = turn.action({ type: 'send_to_agent', text: 'go', delivery: 'queue' })
    await advanceSettled(h.clock, 1_300)
    expect(await action).toMatchObject({ ok: true })
    h.stt.events?.onSpeechStart()
    await flushMicrotasks()
    expect(turn.deps.signal.aborted).toBe(false)
  })
})

describe('turn loop: half-duplex and barge-in (shared brief 3.2)', () => {
  it('gates the recogniser from the first audio until 250 ms after the speech', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    await userSays(h, 'hello')
    h.brain().lastTurn().text('Hello there, friend. ')
    h.brain().lastTurn().done()
    await flushMicrotasks()
    h.speaker().start()
    expect(h.stt.session?.gated).toBe(true)
    h.speaker().playAll()
    await advanceSettled(h.clock, 1_000)
    expect(h.stt.session?.gates).toEqual([true, false])
  })

  it('two detected echoes override the headphones setting and close capture during playback', async () => {
    const h = createFakeHarness({ settings: { headphones: true } })
    await startListening(h)
    await userSays(h, 'status')
    const reply = 'The tests are all passing.'
    h.brain().lastTurn().text(reply)
    h.brain().lastTurn().done()
    await flushMicrotasks()
    h.speaker().playAll()
    await flushMicrotasks()
    await userSays(h, reply)
    await userSays(h, reply)
    expect(h.controller.getSnapshot().interruptBy).toBe('button')
    h.speaker().start()
    expect(h.stt.session?.gated).toBe(true)
    expect(h.brain().turns).toHaveLength(1)
    h.speaker().playAll()
    await advanceSettled(h.clock, 500)
    expect(h.stt.session?.gated).toBe(false)
  })

  it('an echo-safe recogniser is never gated', async () => {
    const h = createFakeHarness({ sttEchoSafe: true })
    await startListening(h)
    await userSays(h, 'hello')
    h.brain().lastTurn().text('Hello there, friend. ')
    await flushMicrotasks()
    h.speaker().start()
    expect(h.stt.session?.gates).toEqual([])
  })

  async function speakingInVoiceMode(): Promise<FakeHarness> {
    const h = createFakeHarness({ tts: { echoCancellable: true } })
    await startListening(h)
    expect(h.controller.getSnapshot().interruptBy).toBe('voice')
    await userSays(h, 'tell me')
    h.brain()
      .lastTurn()
      .text('The first sentence is right here. The second sentence is right here. ')
    await flushMicrotasks()
    h.speaker().start()
    h.speaker().playNext()
    h.clock.advance(1_000)
    return h
  }

  it('stage one pauses and ungates; quiet resumes after 200 ms and gates again', async () => {
    const h = await speakingInVoiceMode()
    const monitor = monitorOf(h)
    monitor.speakFor(160)
    expect(h.speaker().paused).toBe(true)
    expect(h.stt.session?.gated).toBe(false)
    monitor.quiet()
    h.clock.advance(250)
    monitor.level(0.01)
    expect(h.speaker().paused).toBe(false)
    expect(h.stt.session?.gated).toBe(true)
  })

  it('stage two cancels, tells the brain what was heard, and returns to listening without STT', async () => {
    const h = await speakingInVoiceMode()
    const monitor = monitorOf(h)
    monitor.speakFor(500)
    await flushMicrotasks()
    expect(h.brain().lastTurn().deps.signal.aborted).toBe(true)
    expect(h.brain().spoken).toEqual(['The first sentence is right here.'])
    expect(phase(h)).toBe('hearing')
    monitor.quiet()
    h.clock.advance(1_050)
    monitor.level(0.01)
    expect(phase(h)).toBe('listening')
    expect(h.controller.getSnapshot().hint).toBe('not-heard')
  })

  it('ignores monitor speech during the first second of the first playback', async () => {
    const h = createFakeHarness({ tts: { echoCancellable: true } })
    await startListening(h)
    await userSays(h, 'tell me')
    h.brain().lastTurn().text('The first sentence is right here. ')
    await flushMicrotasks()
    h.speaker().start()
    monitorOf(h).speakFor(600)
    expect(h.speaker().paused).toBe(false)
    expect(h.brain().lastTurn().deps.signal.aborted).toBe(false)
  })

  it('interrupt() cancels speech, aborts the turn and listens', async () => {
    const h = createFakeHarness()
    await startListening(h)
    await userSays(h, 'tell me')
    h.brain().lastTurn().text('The first sentence is right here. ')
    await flushMicrotasks()
    h.speaker().start()
    h.controller.interrupt()
    expect(h.brain().lastTurn().deps.signal.aborted).toBe(true)
    expect(phase(h)).toBe('listening')
  })
})

describe('turn loop: deadlines and failures (shared brief 3.1 rule 5, 3.6)', () => {
  it('no first event within 15 s on the first turn (8 s later) is a recoverable layer-failed', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    await userSays(h, 'hello')
    await advanceSettled(h.clock, 14_000, 1_000)
    expect(h.controller.getSnapshot().notice).toBeNull()
    await advanceSettled(h.clock, 2_000, 1_000)
    expect(h.controller.getSnapshot().notice?.code).toBe('layer-failed')
    expect(h.speaker().said.at(-1)).toBe("Sorry, I couldn't answer that. Try again.")
    expect(phase(h)).not.toBe('error')
  })
})
