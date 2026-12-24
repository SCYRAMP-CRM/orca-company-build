import { describe, expect, it } from 'vitest'
import { continuationKind, replayTexts, sentenceCursor } from './voice-replay'

describe('continuationKind: standalone commands only', () => {
  it('recognises continuation with case, punctuation and OK variants', () => {
    for (const text of [
      'go on',
      'Go on.',
      'okay go',
      'OK, go!',
      'ok go on',
      'Okay, go on please',
      'continue',
      'keep going'
    ]) {
      expect(continuationKind(text)).toBe('continue')
    }
  })
  it('recognises stop, wait and backchannel', () => {
    expect(continuationKind('Stop.')).toBe('stop')
    expect(continuationKind('please stop')).toBe('stop')
    expect(continuationKind('Wait a second')).toBe('wait')
    expect(continuationKind('hold on')).toBe('wait')
    expect(continuationKind('uh huh')).toBe('backchannel')
    expect(continuationKind('Aha.')).toBe('backchannel')
    expect(continuationKind('Mhmm')).toBe('backchannel')
    expect(continuationKind('Okay.')).toBe('backchannel')
  })
  it('leaves real requests alone', () => {
    expect(continuationKind('tell Chat 1 to go on')).toBeNull()
    expect(continuationKind('go on with the tests and fix the build')).toBeNull()
    expect(continuationKind('stop the server')).toBeNull()
    expect(continuationKind('what time is it')).toBeNull()
    expect(continuationKind('')).toBeNull()
  })
})

describe('sentenceCursor: from what was actually heard', () => {
  const pieces = ['The tests pass.', 'The build is green.', 'I pushed the fix.']
  it('a cut mid second sentence points at the second sentence', () => {
    expect(sentenceCursor(pieces, 'The tests pass. The build')).toEqual({
      heardPieces: 1,
      interrupted: 1
    })
  })
  it('a cut before any word points at the first sentence', () => {
    expect(sentenceCursor(pieces, '')).toEqual({ heardPieces: 0, interrupted: 0 })
  })
  it('a cut exactly at a sentence boundary points at the next sentence', () => {
    expect(sentenceCursor(pieces, 'The tests pass. The build is green.')).toEqual({
      heardPieces: 2,
      interrupted: 2
    })
  })
  it('everything heard: no interrupted sentence', () => {
    expect(sentenceCursor(pieces, 'The tests pass. The build is green. I pushed the fix.')).toEqual(
      { heardPieces: 3, interrupted: null }
    )
  })
})

describe('replayTexts', () => {
  const pieces = ['One.', 'Two.', 'Three.']
  it('replays the interrupted sentence from its start through the rest', () => {
    expect(replayTexts(pieces, 1)).toEqual(['Two.', 'Three.'])
  })
  it('after a finished answer repeats only the last sentence', () => {
    expect(replayTexts(pieces, null)).toEqual(['Three.'])
  })
  it('nothing said, nothing to replay', () => {
    expect(replayTexts([], null)).toEqual([])
  })
})
