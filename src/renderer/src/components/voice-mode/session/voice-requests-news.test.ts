import { describe, expect, it } from 'vitest'
import { advanceSettled, flushMicrotasks } from './test-stand-ins/fake-clock'
import {
  createFakeHarness,
  startListening,
  userSays,
  type FakeHarness
} from './test-stand-ins/fake-core-deps'
import { approvalRequest } from './test-stand-ins/fake-bridge'

const ALLOW = { type: 'answer_approval', requestId: 'req-1', decision: 'allow' } as const
const FINISHED = {
  type: 'turn-finished',
  outcome: 'success',
  replyText: 'All tests pass.'
} as const

async function readOutAtStart(h: FakeHarness): Promise<void> {
  h.bridge.request = approvalRequest()
  await startListening(h)
}

describe('request readouts (shared brief 3.3)', () => {
  it('a request pending at start is read out by the core, from the template', async () => {
    const h = createFakeHarness()
    await readOutAtStart(h)
    expect(h.cueLog()).toEqual(['attention', 'session-start'])
    expect(h.speaker().said).toEqual([
      'The agent asks for permission.',
      'Run command: npm test',
      'Say allow or deny.'
    ])
    expect(h.brain().turns).toHaveLength(0)
  })

  it('after the readout finished, "yes allow it" is answered and the receipt is spoken by code', async () => {
    const h = createFakeHarness()
    await readOutAtStart(h)
    h.speaker().playAll()
    await flushMicrotasks()
    h.clock.advance(500)
    await userSays(h, 'yes allow it')
    const turn = h.brain().lastTurn()
    const result = turn.action(ALLOW)
    await advanceSettled(h.clock, 1_300)
    expect(await result).toEqual({ ok: true, text: 'Allowed.' })
    expect(h.bridge.approvals).toEqual([
      { requestId: 'req-1', revision: 1, decision: 'allow', denyReason: 'yes allow it' }
    ])
    turn.done()
    await flushMicrotasks()
    expect(h.speaker().said.at(-1)).toBe('Allowed.')
  })

  it('no receipt from code when the brain speaks after the result', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    await userSays(h, 'tell it to run the tests')
    const turn = h.brain().lastTurn()
    const sent = turn.action({ type: 'send_to_agent', text: 'run the tests', delivery: 'queue' })
    await advanceSettled(h.clock, 1_300)
    await sent
    turn.text('I sent it to the agent just now. ')
    turn.done()
    await flushMicrotasks()
    expect(h.speaker().said).toEqual(['I sent it to the agent just now.'])
  })

  it('the receipt is spoken when the brain says nothing after a successful send', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    await userSays(h, 'tell it to run the tests')
    const turn = h.brain().lastTurn()
    turn.text("I'll ask it to run the tests. ")
    const sent = turn.action({ type: 'send_to_agent', text: 'run the tests', delivery: 'queue' })
    await advanceSettled(h.clock, 1_300)
    await sent
    turn.done()
    await flushMicrotasks()
    expect(h.speaker().said).toEqual(["I'll ask it to run the tests.", 'Sent to the agent.'])
  })

  it('a refused answer ends with speech that says it was not answered, then the request is read', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    h.bridge.request = approvalRequest()
    await userSays(h, 'yes, go ahead')
    const turn = h.brain().lastTurn()
    expect(await turn.action(ALLOW)).toMatchObject({ ok: false, refusal: 'not-read-out' })
    turn.done()
    await flushMicrotasks()
    expect(h.speaker().said).toEqual([
      'That was not answered, because I had not read the request out yet.'
    ])
    expect(h.bridge.approvals).toEqual([])
    h.speaker().playAll()
    await flushMicrotasks()
    // No microphone monitor in this session: voice may deny but never allow (review CRIT-4).
    expect(h.speaker().said.slice(1)).toEqual([
      'The agent asks for permission.',
      'Run command: npm test',
      'Say deny or review the request on screen.'
    ])
  })

  it('a speech interruption past half the summary cannot authorize the request', async () => {
    const h = createFakeHarness({ tts: { echoCancellable: true } })
    await readOutAtStart(h)
    const speaker = h.speaker()
    speaker.start()
    speaker.playNext()
    speaker.partial = 'Run command: np'
    h.clock.advance(1_000)
    h.monitor?.speakFor(500)
    const sttStart = h.clock.now()
    h.stt.events?.onSpeechStart()
    h.clock.advance(400)
    h.stt.events?.onUtterance('allow', { startedAtMs: sttStart, speechEndedAtMs: h.clock.now() })
    h.monitor?.quiet()
    await flushMicrotasks()
    const result = h.brain().lastTurn().action(ALLOW)
    await advanceSettled(h.clock, 1_300)
    expect(await result).toMatchObject({ ok: false, refusal: 'not-read-out' })
    expect(h.bridge.approvals).toEqual([])
  })

  it('a button interruption even in the last sentence leaves the request unanswered', async () => {
    const h = createFakeHarness()
    await readOutAtStart(h)
    const speaker = h.speaker()
    speaker.playNext()
    speaker.playNext()
    speaker.partial = 'Say allow'
    h.controller.interrupt()
    await advanceSettled(h.clock, 1_000)
    await userSays(h, 'yes allow it')
    const result = h.brain().lastTurn().action(ALLOW)
    await advanceSettled(h.clock, 1_300)
    expect(await result).toMatchObject({ ok: false, refusal: 'not-read-out' })
    expect(h.bridge.approvals).toEqual([])
  })

  it('a queue drained without playback cannot authorize a request', async () => {
    const h = createFakeHarness()
    await readOutAtStart(h)
    h.speaker().cancel()
    await advanceSettled(h.clock, 1_000)
    await userSays(h, 'yes allow it')
    const result = h.brain().lastTurn().action(ALLOW)
    await advanceSettled(h.clock, 1_300)
    expect(await result).toMatchObject({ ok: false, refusal: 'not-read-out' })
    expect(h.bridge.approvals).toEqual([])
  })

  it('repeats a readout once, shorter, when no answer came within 8 s', async () => {
    const h = createFakeHarness({ monitor: false })
    await readOutAtStart(h)
    h.speaker().playAll()
    await advanceSettled(h.clock, 9_000, 1_000)
    expect(h.speaker().said.slice(3)).toEqual([
      'Still waiting for permission.',
      'Run command: npm test',
      'Say deny or review the request on screen.'
    ])
    h.speaker().playAll()
    await advanceSettled(h.clock, 20_000, 1_000)
    expect(h.speaker().said).toHaveLength(6)
  })

  it('a fence or epoch change clears the presented ledger', async () => {
    const h = createFakeHarness({ monitor: false })
    await readOutAtStart(h)
    h.speaker().playAll()
    await flushMicrotasks()
    h.bridge.reset()
    h.clock.advance(500)
    await userSays(h, 'allow')
    expect(await h.brain().lastTurn().action(ALLOW)).toMatchObject({
      ok: false,
      refusal: 'not-read-out'
    })
  })
})

describe('agent news (shared brief 3.3)', () => {
  it('waits for 1,200 ms of quiet, then one agent-event turn that may only read', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    await userSays(h, 'hello')
    h.brain().lastTurn().text('Hello there, my friend. ')
    h.brain().lastTurn().done()
    await flushMicrotasks()
    h.speaker().playAll()
    await flushMicrotasks()
    h.bridge.emit(FINISHED)
    await advanceSettled(h.clock, 1_100, 100)
    expect(h.brain().turns).toHaveLength(1)
    await advanceSettled(h.clock, 1_000, 100)
    expect(h.brain().turns).toHaveLength(2)
    const turn = h.brain().lastTurn()
    expect(turn.input).toEqual({ kind: 'agent-event', events: [FINISHED] })
    // A turn-finished -> send -> turn-finished chain cannot start: the news turn may not send.
    expect(
      await turn.action({ type: 'send_to_agent', text: 'next task', delivery: 'queue' })
    ).toMatchObject({
      ok: false,
      refusal: 'not-user-turn'
    })
    expect(h.bridge.sends).toEqual([])
  })

  it('drops a cancelled result for 10 s after the layer stopped the agent', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    await userSays(h, 'stop the agent right now please')
    const stopped = h.brain().lastTurn().action({ type: 'interrupt_agent' })
    await advanceSettled(h.clock, 1_300)
    expect(await stopped).toMatchObject({ ok: true })
    h.brain().lastTurn().done()
    await flushMicrotasks()
    h.speaker().playAll()
    h.bridge.emit({ type: 'turn-finished', outcome: 'cancelled', replyText: '' })
    await advanceSettled(h.clock, 3_000, 1_000)
    expect(h.brain().turns).toHaveLength(1)
  })

  it('a result owed to this session and cut before half was heard is told again once, after the next user turn', async () => {
    const h = createFakeHarness({ monitor: false })
    await startListening(h)
    h.bridge.emit(FINISHED, true)
    await advanceSettled(h.clock, 2_000, 1_000)
    const report = h.brain().lastTurn()
    report.text('The agent finished the whole refactor. Every single test passes now. ')
    await flushMicrotasks()
    h.speaker().start()
    h.controller.interrupt()
    await advanceSettled(h.clock, 300, 100)
    await userSays(h, 'what time is it')
    const reply = h.brain().lastTurn()
    reply.text('It is noon right now, friend. ')
    reply.done()
    await flushMicrotasks()
    h.speaker().playAll()
    await advanceSettled(h.clock, 2_000, 1_000)
    expect(h.brain().turns).toHaveLength(3)
    expect(h.brain().lastTurn().input).toEqual({ kind: 'agent-event', events: [FINISHED] })
    h.speaker().start()
    h.controller.interrupt()
    await advanceSettled(h.clock, 300, 100)
    await userSays(h, 'never mind that')
    h.brain().lastTurn().done()
    await flushMicrotasks()
    h.speaker().playAll()
    await advanceSettled(h.clock, 3_000, 1_000)
    expect(h.brain().turns).toHaveLength(4)
  })
})
