// Automatic barge-in on speakers: the capture is echo-cancelled, so the user may talk over a reply;
// playback ducks where the voice can pause, but only recognised words that are not the reply's own
// echo stop it, and they become exactly one next turn. Echo, noise and other sounds never do.
import { describe, expect, it } from 'vitest'
import { confirmsInterruption, createEchoGuard } from './echo-guard'
import { advanceSettled, flushMicrotasks } from './test-stand-ins/fake-clock'
import {
  createFakeHarness,
  startListening,
  type FakeHarness
} from './test-stand-ins/fake-core-deps'

const REPLY = 'The first sentence is right here. The second sentence is right here. '

describe('confirmsInterruption: words heard over playback', () => {
  const playing = 'The first sentence is right here. The second sentence is right here.'
  it('one word confirms only when the reply is not saying it', () => {
    expect(confirmsInterruption('stop', playing)).toBe(true)
    expect(confirmsInterruption('wait', playing)).toBe(true)
    expect(confirmsInterruption('sentence', playing)).toBe(false)
    expect(confirmsInterruption('', playing)).toBe(false)
  })
  it('several words confirm unless they are mostly the reply in order', () => {
    expect(confirmsInterruption('wait a moment please', playing)).toBe(true)
    expect(confirmsInterruption('the second sentence', playing)).toBe(false)
    expect(confirmsInterruption('first sentence is right', playing)).toBe(false)
  })
})

describe('echo guard: text still playing counts as played', () => {
  it('drops an echo of the playing reply before playback ends, keeps other speech', () => {
    const guard = createEchoGuard()
    const playing = 'The first sentence is right here. The second sentence is right here.'
    expect(guard.check('the first sentence is right here', 1_000, 1_000, playing)).toEqual({
      drop: true
    })
    expect(guard.check('the first sentence is right here', 1_000, 1_000)).toEqual({
      drop: false,
      text: 'the first sentence is right here'
    })
    expect(guard.check('stop', 1_000, 1_000, playing)).toEqual({ drop: false, text: 'stop' })
  })
})

async function speakingOnSpeakers(tts: { pausable: boolean }): Promise<FakeHarness> {
  const h = createFakeHarness({ tts: { echoCancellable: false, pausable: tts.pausable } })
  if (!h.monitor) {
    throw new Error('no monitor')
  }
  Object.assign(h.monitor, { echoCancelled: () => true })
  await startListening(h)
  const events = h.stt.events
  if (!events) {
    throw new Error('recogniser not started')
  }
  const at = h.clock.now()
  events.onSpeechStart()
  h.clock.advance(800)
  events.onUtterance('tell me', { startedAtMs: at, speechEndedAtMs: h.clock.now() })
  await flushMicrotasks()
  h.brain().lastTurn().text(REPLY)
  await flushMicrotasks()
  h.speaker().start()
  h.speaker().playNext()
  h.clock.advance(1_000)
  return h
}

function stt(h: FakeHarness) {
  const events = h.stt.events
  if (!events) {
    throw new Error('recogniser not started')
  }
  return events
}

function monitor(h: FakeHarness) {
  if (!h.monitor) {
    throw new Error('no monitor')
  }
  return h.monitor
}

describe('speaker barge-in (echo-cancelled capture, no headphones)', () => {
  it('arms voice interruption and keeps listening through the reply', async () => {
    const h = await speakingOnSpeakers({ pausable: false })
    expect(h.controller.getSnapshot().interruptBy).toBe('voice')
    expect(h.stt.session?.gated).toBe(false)
  })

  it('"wait" over a voice that cannot pause: kept playing until confirmed, then cut; held, no turn, "go on" replays', async () => {
    const h = await speakingOnSpeakers({ pausable: false })
    stt(h).onSpeechStart()
    monitor(h).speakFor(600)
    expect(h.speaker().queue.length).toBeGreaterThan(0)
    const start = h.clock.now()
    stt(h).onPartial('wait')
    expect(h.speaker().queue).toEqual([])
    h.clock.advance(300)
    stt(h).onUtterance('wait', { startedAtMs: start - 600, speechEndedAtMs: h.clock.now() })
    await flushMicrotasks()
    // A standalone wait holds the reply: no brain turn; go on replays the interrupted sentence.
    expect(h.brain().turns).toHaveLength(1)
    const later = h.clock.now()
    stt(h).onSpeechStart()
    h.clock.advance(400)
    stt(h).onUtterance('go on', { startedAtMs: later, speechEndedAtMs: h.clock.now() })
    await flushMicrotasks()
    expect(h.brain().turns).toHaveLength(1)
    expect(h.speaker().queue.join(' ')).toContain('The second sentence is right here.')
  })

  it('"stop" over a pausable voice: ducks at once, cut on the confirmed word', async () => {
    const h = await speakingOnSpeakers({ pausable: true })
    monitor(h).speakFor(200)
    expect(h.speaker().paused).toBe(true)
    stt(h).onPartial('stop')
    expect(h.speaker().queue).toEqual([])
  })

  it('echo alone never cuts: the reply resumes after the quiet window, no new turn', async () => {
    const h = await speakingOnSpeakers({ pausable: true })
    monitor(h).speakFor(700)
    expect(h.speaker().paused).toBe(true)
    stt(h).onPartial('the second sentence is right')
    expect(h.speaker().queue.length).toBeGreaterThan(0)
    monitor(h).quiet()
    await advanceSettled(h.clock, 1_600)
    monitor(h).level(0.01)
    expect(h.speaker().paused).toBe(false)
    expect(h.brain().turns).toHaveLength(1)
  })

  it('noise or another sound without recognised words: no cut, playback resumes', async () => {
    const h = await speakingOnSpeakers({ pausable: true })
    monitor(h).speakFor(900)
    monitor(h).quiet()
    await advanceSettled(h.clock, 1_600)
    monitor(h).level(0.01)
    expect(h.speaker().paused).toBe(false)
    expect(h.speaker().queue.length).toBeGreaterThan(0)
    expect(h.brain().turns).toHaveLength(1)
  })

  it('an echo of the playing sentence as a final utterance is dropped, not a turn', async () => {
    const h = await speakingOnSpeakers({ pausable: false })
    const start = h.clock.now()
    stt(h).onSpeechStart()
    h.clock.advance(900)
    stt(h).onUtterance('The first sentence is right here', {
      startedAtMs: start,
      speechEndedAtMs: h.clock.now()
    })
    await flushMicrotasks()
    expect(h.brain().turns).toHaveLength(1)
    expect(h.speaker().queue.length).toBeGreaterThan(0)
  })

  it('the user repeating a word the reply says is not filtered: its final utterance cuts and becomes the turn', async () => {
    const h = await speakingOnSpeakers({ pausable: false })
    stt(h).onSpeechStart()
    monitor(h).speakFor(400)
    const start = h.clock.now()
    stt(h).onPartial('sentence')
    expect(h.speaker().queue.length).toBeGreaterThan(0)
    h.clock.advance(400)
    stt(h).onUtterance('sentence', { startedAtMs: start - 400, speechEndedAtMs: h.clock.now() })
    await flushMicrotasks()
    expect(h.speaker().queue).toEqual([])
    expect(h.brain().lastTurn().input).toEqual({ kind: 'user', text: 'sentence' })
    expect(h.brain().turns).toHaveLength(2)
  })

  it('with headphones, speech alone still cuts without waiting for words (unchanged)', async () => {
    const h = createFakeHarness({
      tts: { echoCancellable: false, pausable: true },
      settings: { headphones: true }
    })
    await startListening(h)
    const at = h.clock.now()
    stt(h).onSpeechStart()
    h.clock.advance(800)
    stt(h).onUtterance('tell me', { startedAtMs: at, speechEndedAtMs: h.clock.now() })
    await flushMicrotasks()
    h.brain().lastTurn().text(REPLY)
    await flushMicrotasks()
    h.speaker().start()
    h.speaker().playNext()
    h.clock.advance(1_000)
    monitor(h).speakFor(460)
    expect(h.speaker().queue).toEqual([])
  })
})

describe('barge-in edge cases', () => {
  it('a muted microphone never barges in or cuts', async () => {
    const h = await speakingOnSpeakers({ pausable: true })
    h.controller.setMuted(true)
    await flushMicrotasks()
    monitor(h).speakFor(900)
    expect(h.speaker().paused).toBe(false)
    expect(h.speaker().queue.length).toBeGreaterThan(0)
    expect(h.brain().turns).toHaveLength(1)
  })

  it('repeated interruptions: each reply can be stopped once, each giving one turn', async () => {
    const h = await speakingOnSpeakers({ pausable: false })
    for (const word of ['what about the tests', 'and the build']) {
      stt(h).onSpeechStart()
      monitor(h).speakFor(400)
      const start = h.clock.now()
      stt(h).onPartial(word)
      expect(h.speaker().queue).toEqual([])
      h.clock.advance(300)
      stt(h).onUtterance(word, { startedAtMs: start - 400, speechEndedAtMs: h.clock.now() })
      monitor(h).quiet()
      await flushMicrotasks()
      expect(h.brain().lastTurn().input).toEqual({ kind: 'user', text: word })
      h.brain().lastTurn().text(REPLY)
      await flushMicrotasks()
      h.speaker().start()
      h.speaker().playNext()
      h.clock.advance(1_000)
    }
    expect(h.brain().turns).toHaveLength(3)
  })
})

describe('My voice only barge-in (verified words only)', () => {
  async function speakingVerified(): Promise<FakeHarness> {
    const h = createFakeHarness({ tts: { echoCancellable: false, pausable: false } })
    Object.assign(h.stt, { verifiedInputOnly: true, verifiesDuringPlayback: true })
    await startListening(h)
    const at = h.clock.now()
    stt(h).onSpeechStart()
    h.clock.advance(800)
    stt(h).onUtterance('tell me', { startedAtMs: at, speechEndedAtMs: h.clock.now() })
    await flushMicrotasks()
    h.brain().lastTurn().text(REPLY)
    await flushMicrotasks()
    h.speaker().start()
    h.speaker().playNext()
    h.clock.advance(1_000)
    return h
  }

  it('listens through the reply; only verified words cut it (nothing arrives for echo or other voices)', async () => {
    const h = await speakingVerified()
    expect(h.stt.session?.gated).toBe(false)
    h.clock.advance(2_000)
    expect(h.speaker().queue.length).toBeGreaterThan(0)
    stt(h).onSpeechStart()
    const start = h.clock.now()
    stt(h).onPartial('what about the logs')
    expect(h.speaker().queue).toEqual([])
    h.clock.advance(500)
    stt(h).onUtterance('what about the logs', {
      startedAtMs: start,
      speechEndedAtMs: h.clock.now()
    })
    await flushMicrotasks()
    expect(h.brain().turns).toHaveLength(2)
    expect(h.brain().lastTurn().input).toEqual({ kind: 'user', text: 'what about the logs' })
  })
})

describe('echo guard: one playback at a time (fleet report)', () => {
  it('words matched across unrelated earlier lines do not drop a follow-up', () => {
    const guard = createEchoGuard()
    guard.notePlayed('I will check', 1_000)
    guard.notePlayed('Here is the summary of today', 2_000)
    guard.notePlayed("You're now speaking with Research", 3_000)
    expect(guard.check('Check the research notes', 5_000, 5_000)).toEqual({
      drop: false,
      text: 'Check the research notes'
    })
    // An echo of one whole earlier line is still dropped.
    expect(guard.check('here is the summary of today', 5_000, 5_000)).toEqual({ drop: true })
  })
})

describe('echo words: recognisers write numbers their own way', () => {
  const playing = 'One, two, three, four, five, six, seven, eight, nine, ten, eleven, twelve.'
  it('digits heard for spoken numbers are recognised as the echo', () => {
    const guard = createEchoGuard()
    expect(guard.check('1, 2, 3, 4, 5, 6, 7, 8', 1_000, 1_000, playing)).toEqual({ drop: true })
    expect(confirmsInterruption('1, 2, 3', playing)).toBe(false)
    expect(confirmsInterruption('12', playing)).toBe(false)
    expect(confirmsInterruption('stop', playing)).toBe(true)
  })
})

describe('late confirmation on speakers (slow local recogniser)', () => {
  it('words arriving after the user went quiet still stop the reply and become the turn', async () => {
    const h = await speakingOnSpeakers({ pausable: false })
    stt(h).onSpeechStart()
    monitor(h).speakFor(500)
    const start = h.clock.now() - 500
    monitor(h).quiet()
    await advanceSettled(h.clock, 1_800)
    monitor(h).level(0.01)
    expect(h.speaker().queue.length).toBeGreaterThan(0)
    stt(h).onUtterance('show me the logs', { startedAtMs: start, speechEndedAtMs: start + 500 })
    await flushMicrotasks()
    expect(h.speaker().queue).toEqual([])
    expect(h.brain().lastTurn().input).toEqual({ kind: 'user', text: 'show me the logs' })
    expect(h.brain().turns).toHaveLength(2)
  })

  it('a ducked reply resumes after 1.5 s of quiet, and late words still cut it', async () => {
    const h = await speakingOnSpeakers({ pausable: true })
    monitor(h).speakFor(400)
    expect(h.speaker().paused).toBe(true)
    monitor(h).quiet()
    await advanceSettled(h.clock, 1_600)
    monitor(h).level(0.01)
    expect(h.speaker().paused).toBe(false)
    stt(h).onPartial('hold on')
    expect(h.speaker().queue).toEqual([])
  })
})
