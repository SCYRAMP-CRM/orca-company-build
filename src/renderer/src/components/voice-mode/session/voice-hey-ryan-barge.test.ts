// "Hey Ryan" and Done over a reply (item 24): the recogniser stays open through playback even on
// speakers without echo cancellation; only "Hey Ryan" (not the reply's echo, not a lone "hey" or
// "Ryan") stops the reply and opens the next request.
import { describe, expect, it } from 'vitest'
import { flushMicrotasks } from './test-stand-ins/fake-clock'
import {
  createFakeHarness,
  startListening,
  userSays,
  type FakeHarness
} from './test-stand-ins/fake-core-deps'

const REPLY = 'The first sentence is right here. The second sentence is right here. '

async function replying(reply = REPLY, headphones = false): Promise<FakeHarness> {
  const h = createFakeHarness({
    settings: { listenDone: true, headphones },
    tts: { echoCancellable: false, pausable: false }
  })
  await startListening(h)
  await userSays(h, 'Hey Ryan, tell me. Done.')
  expect(h.brain().turns).toHaveLength(1)
  h.brain().lastTurn().text(reply)
  // The brain has finished its words; what remains is their audio (a cue stops that at once).
  h.brain().lastTurn().done()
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

/** Words heard over the reply: a speech start, partials, then the final words. */
async function overReply(h: FakeHarness, partials: string[], final: string): Promise<void> {
  const startedAtMs = h.clock.now()
  stt(h).onSpeechStart()
  for (const partial of partials) {
    h.clock.advance(300)
    stt(h).onPartial(partial)
  }
  h.clock.advance(400)
  stt(h).onUtterance(final, { startedAtMs, speechEndedAtMs: h.clock.now() })
  await flushMicrotasks()
}

describe('"Hey Ryan" interrupts a reply in Hey Ryan and Done', () => {
  it('keeps the recogniser open through the reply on speakers without echo cancellation', async () => {
    const h = await replying()
    expect(h.stt.session?.gated).toBe(false)
    expect(h.speaker().queue.length).toBeGreaterThan(0)
  })

  it.each([false, true])(
    'the first partial with "Hey Ryan" after the echo stops the reply; the final fills the request, headphones=%s',
    async (headphones) => {
      const h = await replying(REPLY, headphones)
      const startedAtMs = h.clock.now()
      stt(h).onSpeechStart()
      h.clock.advance(300)
      stt(h).onPartial('the second sentence')
      expect(h.speaker().queue.length).toBeGreaterThan(0)
      h.clock.advance(300)
      stt(h).onPartial('the second sentence hey ryan')
      expect(h.speaker().queue).toEqual([])
      expect(h.controller.getSnapshot().collectingRequest).toBe(true)
      h.clock.advance(700)
      stt(h).onUtterance('the second sentence hey Ryan, check the build logs.', {
        startedAtMs,
        speechEndedAtMs: h.clock.now()
      })
      await flushMicrotasks()
      expect(h.controller.getSnapshot().userCaption).toBe('check the build logs.')
      await userSays(h, 'Done.')
      expect(h.brain().turns).toHaveLength(2)
      expect(h.brain().lastTurn().input).toMatchObject({
        kind: 'user',
        text: 'check the build logs.'
      })
    }
  )

  it('final words alone (no partials) that overlapped the reply still open the request', async () => {
    const h = await replying()
    await overReply(h, [], 'right here hey ryan run the tests. Done.')
    expect(h.brain().turns).toHaveLength(2)
    expect(h.brain().lastTurn().input).toMatchObject({ text: 'run the tests.' })
  })

  it.each([
    'hey',
    'hey there',
    'Ryan',
    'Ryan said it is fine',
    'hey can you hear me',
    "hey Ryan's laptop",
    'the second sentence is right here',
    'listen',
    'stop'
  ])('%j over the reply does not stop it or open a request', async (words) => {
    const h = await replying()
    await overReply(h, [words], words)
    expect(h.speaker().queue.length).toBeGreaterThan(0)
    expect(h.controller.getSnapshot().collectingRequest).toBeFalsy()
    expect(h.brain().turns).toHaveLength(1)
    await userSays(h, 'Done.')
    expect(h.brain().turns).toHaveLength(1)
  })

  it('a reply that says "Hey Ryan" itself is not cut by its own echo', async () => {
    const h = await replying('Hey Ryan, the build passed. The tests passed too. ')
    await overReply(h, ['hey ryan the build'], 'hey ryan the build passed')
    expect(h.speaker().queue.length).toBeGreaterThan(0)
    expect(h.controller.getSnapshot().collectingRequest).toBeFalsy()
  })

  it('repeated echo while listening through replies never forces button mode', async () => {
    const h = await replying()
    await overReply(h, ['the first sentence'], 'the first sentence is right here')
    await overReply(h, ['the second sentence'], 'the second sentence is right here')
    await overReply(h, ['the first'], 'the first sentence is right here')
    expect(h.stt.session?.gated).toBe(false)
    await overReply(h, ['hey ryan'], 'hey ryan stop. Done.')
    expect(h.speaker().queue).toEqual([])
    expect(h.brain().turns).toHaveLength(2)
  })
})
