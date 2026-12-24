// Sentence replay in the session: "go on" after an interruption replays the interrupted sentence
// from its start through the rest of the reply, locally (no brain turn, no history); after a reply
// heard to the end it repeats only the last sentence; a backchannel after a cut-in apologises once.
import { describe, expect, it } from 'vitest'
import { flushMicrotasks } from './test-stand-ins/fake-clock'
import {
  createFakeHarness,
  startListening,
  type FakeHarness
} from './test-stand-ins/fake-core-deps'

const REPLY = 'The first sentence is right here. The second sentence is right here. '

function stt(h: FakeHarness) {
  if (!h.stt.events) {
    throw new Error('recogniser not started')
  }
  return h.stt.events
}

async function say(h: FakeHarness, text: string, ms = 600): Promise<void> {
  const at = h.clock.now()
  stt(h).onSpeechStart()
  h.clock.advance(ms)
  stt(h).onUtterance(text, { startedAtMs: at, speechEndedAtMs: h.clock.now() })
  await flushMicrotasks()
}

/** A reply playing on speakers with its first sentence heard, then cut by the user's words. */
async function cutAfterFirstSentence(): Promise<FakeHarness> {
  const h = createFakeHarness({ tts: { echoCancellable: false, pausable: false } })
  if (!h.monitor) {
    throw new Error('no monitor')
  }
  Object.assign(h.monitor, { echoCancelled: () => true })
  await startListening(h)
  await say(h, 'tell me')
  h.brain().lastTurn().text(REPLY)
  h.brain().lastTurn().done()
  await flushMicrotasks()
  h.speaker().start()
  h.speaker().playNext()
  h.clock.advance(1_000)
  stt(h).onSpeechStart()
  h.monitor.speakFor(400)
  stt(h).onPartial('hang on there')
  expect(h.speaker().queue).toEqual([])
  h.monitor.quiet()
  return h
}

describe('sentence replay', () => {
  it('"go on" after a cut replays the interrupted sentence through the rest, with no brain turn', async () => {
    const h = await cutAfterFirstSentence()
    await say(h, 'Go on.')
    expect(h.brain().turns).toHaveLength(1)
    expect(h.speaker().queue.join(' ')).toBe('The second sentence is right here.')
  })

  it('"okay go" works the same way (OK variants)', async () => {
    const h = await cutAfterFirstSentence()
    await say(h, 'OK, go!')
    expect(h.brain().turns).toHaveLength(1)
    expect(h.speaker().queue.join(' ')).toBe('The second sentence is right here.')
  })

  it('a backchannel after the user cut in apologises once, then replays', async () => {
    const h = await cutAfterFirstSentence()
    await say(h, 'uh huh')
    expect(h.brain().turns).toHaveLength(1)
    expect(h.speaker().queue.join(' ')).toBe('Sorry. The second sentence is right here.')
  })

  it('"stop" after a cut drops the reply: nothing is said, no turn; a later "go on" is an ordinary request', async () => {
    const h = await cutAfterFirstSentence()
    await say(h, 'stop')
    expect(h.brain().turns).toHaveLength(1)
    expect(h.speaker().queue).toEqual([])
    await say(h, 'go on')
    expect(h.brain().turns).toHaveLength(2)
  })

  it('"wait" keeps the reply for a later "go on"', async () => {
    const h = await cutAfterFirstSentence()
    await say(h, 'wait')
    expect(h.speaker().queue).toEqual([])
    await say(h, 'go on')
    expect(h.brain().turns).toHaveLength(1)
    expect(h.speaker().queue.join(' ')).toBe('The second sentence is right here.')
  })

  it('a new request replaces the paused reply (never resumed over it)', async () => {
    const h = await cutAfterFirstSentence()
    await say(h, 'what about the build')
    expect(h.brain().turns).toHaveLength(2)
    expect(h.brain().lastTurn().input).toEqual({ kind: 'user', text: 'what about the build' })
  })

  it('a reply heard to the end: "go on" repeats only its last sentence', async () => {
    const h = createFakeHarness()
    await startListening(h)
    await say(h, 'tell me')
    h.brain().lastTurn().text(REPLY)
    h.brain().lastTurn().done()
    await flushMicrotasks()
    h.speaker().start()
    h.speaker().playAll()
    await flushMicrotasks()
    h.clock.advance(1_000)
    await say(h, 'go on')
    expect(h.brain().turns).toHaveLength(1)
    expect(h.speaker().queue.join(' ')).toBe('The second sentence is right here.')
  })
})
