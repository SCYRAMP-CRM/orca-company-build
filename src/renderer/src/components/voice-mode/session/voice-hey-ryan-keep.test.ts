// "Hey Ryan" and Done: a request completed by Done is never dropped by the next "Hey Ryan".
// Tester on Dev 7c0aeced (After I finish, Zira, headphones and speakers): "Done done done" ended
// the first request, its turn was still thinking when the user began the next "Hey Ryan", and the
// speech aborted it (rule 4); re-sent later, the next cue then cut it before its action ran.
import { describe, expect, it } from 'vitest'
import type { VoiceAction } from '../contracts'
import { advanceSettled, flushMicrotasks } from './test-stand-ins/fake-clock'
import {
  createFakeHarness,
  startListening,
  userSays,
  type FakeHarness
} from './test-stand-ins/fake-core-deps'

const RESTART: VoiceAction = { type: 'send_to_agent', text: 'restart staging', delivery: 'queue' }
const TASKS: VoiceAction = { type: 'send_to_agent', text: 'list open tasks', delivery: 'queue' }

async function session(headphones: boolean, listenDone = true): Promise<FakeHarness> {
  const h = createFakeHarness({ settings: { listenDone, headphones } })
  await startListening(h)
  return h
}

/** A final the recogniser settles late (After I finish: quiet, then transcription). */
async function settleLate(h: FakeHarness, text: string, speechMs: number, lateMs: number) {
  const events = h.stt.events!
  const startedAtMs = h.clock.now()
  events.onSpeechStart()
  h.clock.advance(speechMs)
  const speechEndedAtMs = h.clock.now()
  await advanceSettled(h.clock, lateMs)
  events.onUtterance(text, { startedAtMs, speechEndedAtMs })
  await flushMicrotasks()
}

const userTexts = (h: FakeHarness): string[] =>
  h.brain().turns.map((turn) => (turn.input.kind === 'user' ? turn.input.text : ''))

describe.each([false, true])('a completed request survives the next Hey Ryan, headphones=%s', (headphones) => {
  it('delayed Done final, next cue begun while the turn thinks: both requests act once', async () => {
    const h = await session(headphones)
    await userSays(h, 'Hey Ryan.', 700)
    await userSays(h, 'Restart the staging server', 1_600)
    await settleLate(h, 'Done done done', 900, 1_600)
    expect(userTexts(h)).toEqual(['Restart the staging server'])
    const first = h.brain().lastTurn()
    // The next "Hey Ryan" begins while the first turn is still thinking: no audio, no action yet
    // (the brain asks for its action only afterwards, as in the browser run).
    h.clock.advance(800)
    h.stt.events!.onSpeechStart()
    await flushMicrotasks()
    expect(first.ended).toBe(false)
    const firstAction = first.action(RESTART)
    h.clock.advance(700)
    const cueEnd = h.clock.now()
    await advanceSettled(h.clock, 1_500)
    h.stt.events!.onUtterance('Hey Ryan.', { startedAtMs: cueEnd - 700, speechEndedAtMs: cueEnd })
    await flushMicrotasks()
    expect(h.controller.getSnapshot().collectingRequest).toBe(true)
    await advanceSettled(h.clock, 2_000)
    expect(await firstAction).toMatchObject({ ok: true })
    first.done()
    await flushMicrotasks()
    await userSays(h, 'List the open tasks', 1_400)
    await userSays(h, 'Done.', 500)
    await advanceSettled(h.clock, 500)
    expect(userTexts(h)).toEqual(['Restart the staging server', 'List the open tasks'])
    const second = h.brain().lastTurn().action(TASKS)
    await advanceSettled(h.clock, 2_000)
    expect(await second).toMatchObject({ ok: true })
    // One send per request: nothing abandoned, nothing re-sent.
    // (Each send carries the voice provenance line before the instruction.)
    expect(h.bridge.sends.map((send) => send.body.split('\n').at(-1))).toEqual(['restart staging', 'list open tasks'])
  })

  it('Hey Ryan over the reply stops its audio, not its work, and nothing more of it is spoken', async () => {
    const h = await session(headphones)
    await userSays(h, 'Hey Ryan, read me the long report and file it.', 2_000)
    await userSays(h, 'Done.', 500)
    const turn = h.brain().lastTurn()
    turn.text('Here is the long report. The first build failed on the layout test. ')
    await flushMicrotasks()
    h.speaker().start()
    h.speaker().playNext()
    h.clock.advance(400)
    await userSays(h, 'Hey Ryan.', 700)
    expect(h.controller.getSnapshot().collectingRequest).toBe(true)
    expect(h.speaker().queue).toEqual([])
    expect(turn.ended).toBe(false)
    // The brain goes on: its action completes, its later words stay silent.
    turn.text('The second build passed after the retry. ')
    const filed = turn.action(RESTART)
    await advanceSettled(h.clock, 2_000)
    expect(await filed).toMatchObject({ ok: true })
    expect(h.speaker().queue.join(' ')).not.toContain('second build')
    turn.done()
    await flushMicrotasks()
    expect(h.bridge.sends).toHaveLength(1)
  })

  it('an action already run is not run again when the next request starts', async () => {
    const h = await session(headphones)
    await userSays(h, 'Hey Ryan, restart the staging server.', 2_000)
    await userSays(h, 'Done.', 500)
    const first = h.brain().lastTurn()
    const ran = first.action(RESTART)
    await advanceSettled(h.clock, 2_000)
    expect(await ran).toMatchObject({ ok: true })
    await userSays(h, 'Hey Ryan.', 700)
    first.done()
    await flushMicrotasks()
    await userSays(h, 'List the open tasks. Done.', 1_800)
    await advanceSettled(h.clock, 500)
    expect(userTexts(h)).toEqual(['restart the staging server.', 'List the open tasks.'])
    expect(h.bridge.sends).toHaveLength(1)
  })

  it('the stop button still cancels a held action', async () => {
    const h = await session(headphones)
    await userSays(h, 'Hey Ryan, restart the staging server.', 2_000)
    await userSays(h, 'Done.', 500)
    const result = h.brain().lastTurn().action(RESTART)
    h.clock.advance(200)
    h.controller.interrupt()
    await advanceSettled(h.clock, 2_000)
    expect(await result).toMatchObject({ ok: false })
    expect(h.bridge.sends).toEqual([])
  })
})

describe('setting off: ordinary conversation keeps its rule', () => {
  it('speech while a turn thinks still aborts it (and re-sends with the next words)', async () => {
    const h = await session(true, false)
    await userSays(h, 'restart the staging server', 1_200)
    const first = h.brain().lastTurn()
    h.stt.events!.onSpeechStart()
    await flushMicrotasks()
    expect(first.ended).toBe(true)
  })
})

describe('an explicit spoken cancel still cancels a held action; mentions and new requests do not', () => {
  it.each([
    ["wait, don't", true],
    ['wait, do not run them.', true],
    ['cancel that', true],
    ['stop', true],
    ["no, don't", true],
    ['never mind', true],
    ["hold on, don't send it", true],
    ['', false],
    ['tell Sam to stop the deploy', false],
    ['stop the staging server', false],
    ['no, run the tests instead', false],
    ['wait for the build, then deploy', false],
    ['cancel the meeting with Sam', false],
    ["don't forget to update the changelog", false]
  ])('explicitCancel(%j) is %s', async (words, cancel) => {
    const { explicitCancel } = await import('./voice-listen-done')
    expect(explicitCancel(words)).toBe(cancel)
  })

  async function heldAction(headphones: boolean) {
    const h = await session(headphones)
    await userSays(h, 'Hey Ryan, tell it to run the tests.')
    await userSays(h, 'Done.', 400)
    const result = h.brain().lastTurn().action({ type: 'send_to_agent', text: 'run the tests', delivery: 'queue' })
    // The next words begin during the 1.2 s hold and settle later (After I finish timing).
    h.clock.advance(600)
    h.stt.events!.onSpeechStart()
    await flushMicrotasks()
    await advanceSettled(h.clock, 1_500)
    return { h, result }
  }

  async function settleWith(h: FakeHarness, text: string) {
    h.stt.events!.onUtterance(text, { startedAtMs: h.clock.now() - 1_500, speechEndedAtMs: h.clock.now() - 100 })
    await advanceSettled(h.clock, 1_500)
  }

  it.each([false, true])('"Hey Ryan, wait, don\'t" cancels the held action, headphones=%s', async (headphones) => {
    const { h, result } = await heldAction(headphones)
    await settleWith(h, "Hey Ryan, wait, don't.")
    expect(await result).toMatchObject({ ok: false })
    expect(h.bridge.sends).toEqual([])
  })

  it.each([false, true])('an ordinary next request keeps the held action, headphones=%s', async (headphones) => {
    const { h, result } = await heldAction(headphones)
    await settleWith(h, 'Hey Ryan, list the open tasks.')
    expect(await result).toMatchObject({ ok: true })
    expect(h.controller.getSnapshot().collectingRequest).toBe(true)
    expect(h.bridge.sends).toHaveLength(1)
  })

  it.each([false, true])('a cancel word inside a new request does not cancel, headphones=%s', async (headphones) => {
    const { h, result } = await heldAction(headphones)
    await settleWith(h, 'Hey Ryan, tell Sam to stop the deploy.')
    expect(await result).toMatchObject({ ok: true })
    expect(h.bridge.sends).toHaveLength(1)
  })

  it.each([false, true])('a bare Hey Ryan does not cancel, headphones=%s', async (headphones) => {
    const { h, result } = await heldAction(headphones)
    await settleWith(h, 'Hey Ryan.')
    expect(await result).toMatchObject({ ok: true })
    expect(h.bridge.sends).toHaveLength(1)
  })
})
