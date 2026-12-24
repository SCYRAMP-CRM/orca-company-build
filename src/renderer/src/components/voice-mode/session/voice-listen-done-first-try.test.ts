import { describe, expect, it } from 'vitest'
import { advanceSettled, flushMicrotasks } from './test-stand-ins/fake-clock'
import type { VoiceAction } from '../contracts'
import { createFakeHarness, startListening, userSays } from './test-stand-ins/fake-core-deps'
import { parseListenCue } from './voice-listen-done'

async function session(headphones: boolean) {
  const h = createFakeHarness({ settings: { listenDone: true, headphones } })
  await startListening(h)
  return h
}

/** The owner's own failing utterance, as Nemotron live returned it on 2026-12-14 (chat 77aebabb). */
const SEND: VoiceAction = { type: 'send_to_agent', text: 'run the tests', delivery: 'queue' }

const OWNER_MERGED = 'That was one big problem. Done, done, done, done, done.'

describe('Hey Ryan and Done ends on the first clear Done', () => {
  it.each([
    ['Done', ''],
    ['Done.', ''],
    ['DONE!', ''],
    ['Check the build logs. Done.', 'Check the build logs.'],
    ['Check the build logs? Done', 'Check the build logs?'],
    [OWNER_MERGED, 'That was one big problem.'],
    ['check the build logs done done', 'check the build logs'],
    ['Done. Done.', ''],
    ['I am done. Done.', 'I am done.'],
    // Zira live, fast and unpunctuated (tester ld2 on 09a8c2ef).
    ['dun dun done', ''],
    ['dun dun dun done', ''],
    ['check the logs dun dun done', 'check the logs'],
    ['Done don done.', ''],
    // Zira live, fast "Done done done done done" with no real done (tester on ccd129a3).
    ['dun dun dun dun', ''],
    ['check the logs dun dun dun', 'check the logs']
  ])('reads %j as Done after %j', (text, rest) => {
    const cue = parseListenCue(text)
    expect(cue.done).toBe(true)
    expect(cue.rest).toBe(rest)
  })

  it.each([
    'I am not done yet',
    'Almost done.',
    'Get it done',
    'Is the build done?',
    'Done with that, now run lint',
    'Done. Now also check the tests.',
    'When it is done, tell me',
    'Dune',
    '“Done”',
    'You should listen to the recording',
    'I said listen',
    'dun',
    'Don',
    'dun dun',
    'Ask Don',
    'the job is dun dun',
    'Don Dunn',
    'Ask Don about it'
  ])('keeps %j as ordinary words: no Done', (text) => {
    expect(parseListenCue(text).done).toBe(false)
  })

  it.each([
    ['Listen to the plan when you are done', false],
    ['Listen.', false],
    ['Listen, check the logs', false],
    ['Hey', false],
    ['Hey, can you check the logs', false],
    ['Ryan', false],
    ['Ryan, check the logs', false],
    ['Hey there Ryan', false],
    ["Hey Ryan's build failed", false],
    ['I said hey Ryan', false],
    ['Hey Bryan, check the logs', false],
    ['Hey Ryan.', true],
    ['Hey Ryan', true],
    ['Hey, Ryan, check the logs', true],
    ['hey ryan check the logs', true],
    ['HEY RYAN! check the logs', true]
  ])('opens a request on %j: %s', (text, opens) => {
    expect(parseListenCue(text).listen).toBe(opens)
  })

  it('ld2: repeats of Done end one request, and the next Hey Ryan starts a fresh one', async () => {
    const h = await session(false)
    await userSays(h, 'Hey Ryan, check the build logs.')
    await userSays(h, 'Done, done, done.')
    await userSays(h, 'Done done done done done')
    await userSays(h, 'dun dun dun done')
    // The first request's turn finishes (a new cue never drops it; it would wait for it).
    h.brain().lastTurn().done()
    await flushMicrotasks()
    await userSays(h, 'Hey Ryan, now run the tests.')
    await userSays(h, 'Done.')
    expect(h.brain().turns.map((t) => (t.input as { text?: string }).text)).toEqual([
      'check the build logs.',
      'now run the tests.'
    ])
  })

  it('ld2: ordinary "listen", "hey" or "Ryan" while waiting does not open a request', async () => {
    const h = await session(false)
    await userSays(h, 'Listen to the plan when you are done.')
    await userSays(h, 'Listen, check the logs.')
    await userSays(h, 'Hey, are you there?')
    await userSays(h, 'Ryan said the build is fine.')
    await userSays(h, 'I told him hey Ryan, done.')
    expect(h.controller.getSnapshot().collectingRequest).toBeFalsy()
    await userSays(h, 'Done.')
    expect(h.brain().turns).toHaveLength(0)
  })

  it.each([false, true])(
    'sends the dictation once when Done is joined to it, headphones=%s',
    async (headphones) => {
      const h = await session(headphones)
      await userSays(h, 'Hey Ryan, I want you to ask the lead bot which model is more accurate.')
      await userSays(h, OWNER_MERGED)
      expect(h.brain().turns).toHaveLength(1)
      expect(h.brain().lastTurn().input).toMatchObject({
        kind: 'user',
        text: 'I want you to ask the lead bot which model is more accurate. That was one big problem.'
      })
      const snapshot = h.controller.getSnapshot()
      expect(snapshot.collectingRequest).toBe(false)
      expect(snapshot.hint).toBe('request-sent')
      expect(snapshot.userCaption).toBe(
        'I want you to ask the lead bot which model is more accurate. That was one big problem.'
      )
      // Saying Done again after it was taken changes nothing.
      await userSays(h, 'Done.')
      await userSays(h, 'Done, done.')
      expect(h.brain().turns).toHaveLength(1)
    }
  )

  it.each([false, true])(
    'a one-breath "Hey Ryan ... Done" sends at once, headphones=%s',
    async (headphones) => {
      const h = await session(headphones)
      await userSays(h, 'Hey Ryan, check the build logs for errors. Done.')
      expect(h.brain().turns).toHaveLength(1)
      expect(h.brain().lastTurn().input).toMatchObject({
        text: 'check the build logs for errors.'
      })
    }
  )

  it('keeps ordinary done and listen words inside the dictation and stays listening', async () => {
    const h = await session(false)
    await userSays(h, 'Hey Ryan.')
    await userSays(h, 'You should listen to the recording.')
    await userSays(h, 'Tell me when it is done.')
    await userSays(h, 'Get it done')
    await userSays(h, 'Hey Ryan')
    expect(h.brain().turns).toHaveLength(0)
    expect(h.controller.getSnapshot().collectingRequest).toBe(true)
    expect(h.controller.getSnapshot().phase).toBe('listening')
    await userSays(h, 'Done')
    expect(h.brain().turns).toHaveLength(1)
    expect(h.brain().lastTurn().input).toMatchObject({
      text: 'You should listen to the recording. Tell me when it is done. Get it done'
    })
  })

  it('never takes the reply’s own spoken "done" as the cue, on speakers', async () => {
    const h = await session(false)
    await userSays(h, 'Hey Ryan, push the branch.')
    await userSays(h, 'Done.')
    expect(h.brain().turns).toHaveLength(1)
    const turn = h.brain().lastTurn()
    turn.text('All done. The branch is pushed. ')
    turn.done()
    await flushMicrotasks()
    h.speaker().start()
    await flushMicrotasks()
    // The reply's own words come back through the mic while it plays.
    await userSays(h, 'Done.', 300)
    h.speaker().playAll()
    await flushMicrotasks()
    await advanceSettled(h.clock, 1_000)
    await userSays(h, 'Hey Ryan, now open the pull request.')
    expect(h.controller.getSnapshot().collectingRequest).toBe(true)
    expect(h.brain().turns).toHaveLength(1)
    await userSays(h, 'Done.')
    expect(h.brain().turns).toHaveLength(2)
    expect(h.brain().lastTurn().input).toMatchObject({ text: 'now open the pull request.' })
  })

  it.each([false, true])(
    'a second Done during the action hold does not lose the action, headphones=%s',
    async (headphones) => {
      const h = await session(headphones)
      await userSays(h, 'Hey Ryan, tell it to run the tests.')
      await userSays(h, 'Done.', 400)
      const turn = h.brain().lastTurn()
      const result = turn.action(SEND)
      // The user says Done again while the action waits out its 1.2 s hold; the recogniser
      // settles it later (After I finish: about 0.7 s of quiet plus transcription).
      h.clock.advance(600)
      h.stt.events?.onSpeechStart()
      await flushMicrotasks()
      await advanceSettled(h.clock, 1_500)
      h.stt.events?.onUtterance('Done.', {
        startedAtMs: h.clock.now() - 1_500,
        speechEndedAtMs: h.clock.now() - 1_100
      })
      await advanceSettled(h.clock, 500)
      expect(await result).toMatchObject({ ok: true })
      expect(h.brain().turns).toHaveLength(1)
    }
  )

  it('a new Hey Ryan during the action hold still stops the action', async () => {
    const h = await session(false)
    await userSays(h, 'Hey Ryan, tell it to run the tests.')
    await userSays(h, 'Done.', 400)
    const result = h.brain().lastTurn().action(SEND)
    h.clock.advance(600)
    h.stt.events?.onSpeechStart()
    await flushMicrotasks()
    await advanceSettled(h.clock, 1_500)
    h.stt.events?.onUtterance('Hey Ryan, wait, do not run them.', {
      startedAtMs: h.clock.now() - 1_500,
      speechEndedAtMs: h.clock.now() - 100
    })
    await advanceSettled(h.clock, 500)
    expect(await result).toMatchObject({ ok: false })
    expect(h.controller.getSnapshot().collectingRequest).toBe(true)
  })
})
