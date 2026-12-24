// Shared brief 3.1 rule 7: what the user says while the brain is still opening is held, answered
// once it opens, and dropped as a recoverable layer-failed (said aloud) after 15 s.
import { describe, expect, it } from 'vitest'
import { advanceSettled, flushMicrotasks } from './test-stand-ins/fake-clock'
import {
  createFakeHarness,
  startListening,
  userSays,
  type FakeHarness
} from './test-stand-ins/fake-core-deps'

const snap = (h: FakeHarness) => h.controller.getSnapshot()

async function listeningWithBrainStillOpening(): Promise<FakeHarness> {
  const h = createFakeHarness({ monitor: false })
  h.state.brainSetup = (brain) => {
    brain.holdOpen = true
  }
  await startListening(h)
  expect(snap(h).phase).toBe('listening')
  return h
}

describe('an utterance before the brain is open', () => {
  it('is held, then answered as soon as the brain opens', async () => {
    const h = await listeningWithBrainStillOpening()
    await userSays(h, 'what did you just tell me')
    expect(snap(h).phase).toBe('thinking')
    expect(snap(h).hint).toBe('getting-ready')
    expect(h.brain().turns).toHaveLength(0)
    h.brain().resolveOpen()
    await flushMicrotasks()
    expect(h.brain().turns).toHaveLength(1)
    expect(h.brain().lastTurn().input).toEqual({ kind: 'user', text: 'what did you just tell me' })
    expect(snap(h).hint).toBeNull()
    expect(snap(h).notice).toBeNull()
  })

  it('joins a second utterance to the held one instead of dropping the first', async () => {
    const h = await listeningWithBrainStillOpening()
    await userSays(h, 'ask it to run the tests')
    h.clock.advance(1_000)
    await userSays(h, 'and then tell me the result')
    h.brain().resolveOpen()
    await flushMicrotasks()
    expect(h.brain().turns).toHaveLength(1)
    expect(h.brain().lastTurn().input).toEqual({
      kind: 'user',
      text: 'ask it to run the tests and then tell me the result'
    })
  })

  it('waits for an utterance in progress when the brain opens, then sends both as one', async () => {
    const h = await listeningWithBrainStillOpening()
    await userSays(h, 'first part')
    h.clock.advance(1_000)
    h.stt.events?.onSpeechStart()
    h.brain().resolveOpen()
    await flushMicrotasks()
    expect(h.brain().turns).toHaveLength(0)
    h.clock.advance(600)
    h.stt.events?.onUtterance('second part', {
      startedAtMs: h.clock.now() - 600,
      speechEndedAtMs: h.clock.now()
    })
    await flushMicrotasks()
    expect(h.brain().turns).toHaveLength(1)
    expect(h.brain().lastTurn().input).toEqual({ kind: 'user', text: 'first part second part' })
  })

  it('is dropped after 15 s as a recoverable layer-failed, and the fixed line is spoken', async () => {
    const h = await listeningWithBrainStillOpening()
    await userSays(h, 'hello there')
    await advanceSettled(h.clock, 16_000, 500)
    expect(snap(h).notice?.code).toBe('layer-failed')
    expect(snap(h).phase).not.toBe('error')
    expect(h.speaker().said).toContain("Sorry, I couldn't answer that. Try again.")
    h.brain().resolveOpen()
    await flushMicrotasks()
    expect(h.brain().turns).toHaveLength(0)
  })
})
