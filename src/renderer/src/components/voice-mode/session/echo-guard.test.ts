import { describe, expect, it } from 'vitest'
import { createEchoGuard } from './echo-guard'
import { holdsRefusalWord, wordCount } from './voice-refusal-words'

describe('echo guard (shared brief 3.2)', () => {
  it('drops an utterance whose words are mostly an in-order subsequence of recent playback', () => {
    const guard = createEchoGuard()
    guard.notePlayed('The agent finished and all two hundred tests pass now.', 1_000)
    expect(guard.check('agent finished all tests pass', 20_000, 20_000)).toEqual({ drop: true })
  })

  it('forgets playback older than 30 s', () => {
    const guard = createEchoGuard()
    guard.notePlayed('The agent finished and all two hundred tests pass now.', 1_000)
    expect(guard.check('agent finished all tests pass', 40_000, 40_000).drop).toBe(false)
  })

  it('drops a short contiguous run only when it ended within 3 s of playback', () => {
    const guard = createEchoGuard()
    guard.notePlayed('Say allow or deny', 1_000)
    expect(guard.check('allow or deny', 3_500, 3_500)).toEqual({ drop: true })
    expect(guard.check('allow or deny', 9_000, 9_000).drop).toBe(false)
  })

  it('never drops a one-word answer that the assistant also said', () => {
    const guard = createEchoGuard()
    guard.notePlayed('Say allow or deny', 1_000)
    expect(guard.check('allow', 1_200, 1_200)).toEqual({ drop: false, text: 'allow' })
  })

  it('strips a leading overlap with the end of playback', () => {
    const guard = createEchoGuard()
    guard.notePlayed('Should I send it to the agent', 1_000)
    expect(guard.check('the agent yes send the full report please', 9_000, 9_000)).toEqual({
      drop: false,
      text: 'yes send the full report please'
    })
  })
})

describe('refusal and hold words (shared brief 3.4 rule 6)', () => {
  it.each([
    ["no, don't allow it", true],
    ['wait', true],
    ['nahi', true],
    ['hold on a second, allow', true],
    ['do not allow that', true],
    ['yes allow it', false],
    ['allow', false]
  ])('"%s" -> %s', (utterance, refused) => {
    expect(holdsRefusalWord(utterance)).toBe(refused)
  })

  it('counts words for the short "stop" rule', () => {
    expect(wordCount('stop, stop!')).toBe(2)
    expect(wordCount('please stop the agent now')).toBe(5)
  })
})
