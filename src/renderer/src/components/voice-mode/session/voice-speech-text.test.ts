import { describe, expect, it } from 'vitest'
import { createSpeechSanitiser, sanitiseSpeech } from './speech-sanitiser'
import { createSentenceChunker } from './sentence-chunker'
import { firstSentenceEndAtMs, firstSentenceMarkIndex, firstWordAtMs } from './first-sentence-end'

function streamed(deltas: string[]): string {
  const sanitiser = createSpeechSanitiser()
  return (deltas.map((delta) => sanitiser.push(delta)).join('') + sanitiser.flush()).trim()
}

describe('speech sanitiser', () => {
  it('drops fenced code even when the fence is split across deltas', () => {
    expect(streamed(['Here it is:\n``', '`ts\nconst a = 1\n', '``', '`\nDone now.'])).toBe(
      'Here it is: Done now.'
    )
  })

  it('strips markdown markers, backticks and bullets, keeping the words', () => {
    expect(sanitiseSpeech('## Plan\n- **Run** the `npm test` suite\n- Fix _two_ files')).toBe(
      'Plan. Run the npm test suite. Fix two files'
    )
  })

  it('turns URLs into "a link" and keeps link text without its target', () => {
    expect(
      sanitiseSpeech('See https://example.com/a?b=c and [the docs](https://x.dev/y) now')
    ).toBe('See a link and the docs now')
  })

  it('keeps snake_case, arithmetic and file names intact', () => {
    expect(sanitiseSpeech('Edit index.ts, set max_retries to 2*3.')).toBe(
      'Edit index.ts, set max_retries to 2*3.'
    )
  })
})

describe('sentence chunker', () => {
  it('never splits inside numbers, versions, file names or abbreviations', () => {
    const chunker = createSentenceChunker({ gapless: true })
    const pieces = [
      ...chunker.push('Version v1.2 of index.ts costs 3.14 dollars, e.g. this one. '),
      ...chunker.push('Next sentence here.'),
      ...chunker.flush()
    ]
    expect(pieces).toEqual([
      'Version v1.2 of index.ts costs 3.14 dollars,',
      'e.g. this one.',
      'Next sentence here.'
    ])
  })

  it('gapless: releases the first clause early, then whole sentences', () => {
    const chunker = createSentenceChunker({ gapless: true })
    expect(chunker.push('The agent finished the refactor, ')).toEqual([
      'The agent finished the refactor,'
    ])
    expect(chunker.push('and all tests pass. It took')).toEqual(['and all tests pass.'])
    expect(chunker.flush()).toEqual(['It took'])
  })

  it('not gapless: whole sentences only, joining a short one to the next when available', () => {
    const chunker = createSentenceChunker({ gapless: false })
    expect(chunker.push('The agent finished the refactor, and')).toEqual([])
    expect(chunker.push(' all tests pass. Sure. That is the whole story today. ')).toEqual([
      'The agent finished the refactor, and all tests pass.',
      'Sure. That is the whole story today.'
    ])
    expect(chunker.push('Ok. ')).toEqual(['Ok.'])
    expect(chunker.flush()).toEqual([])
  })
})

describe('first sentence end (shared brief 3.11)', () => {
  it('ignores marks before character 12 and marks not followed by whitespace', () => {
    expect(firstSentenceMarkIndex('Hi. Yes, v1.2 shipped. More')).toBe(21)
    expect(firstSentenceMarkIndex('No mark in this reply')).toBeNull()
    expect(firstSentenceMarkIndex('Twelve chars!')).toBe(12)
  })

  it('times the delta that shows the mark is followed by whitespace', () => {
    const deltas = [
      { atMs: 100, text: 'Okay. The tests' },
      { atMs: 150, text: ' all passed.' },
      { atMs: 210, text: ' Anything else?' }
    ]
    expect(firstWordAtMs(deltas)).toBe(100)
    expect(firstSentenceEndAtMs(deltas)).toBe(210)
  })

  it('a reply with no such mark ends where the reply ends', () => {
    expect(
      firstSentenceEndAtMs([
        { atMs: 5, text: '  ' },
        { atMs: 9, text: 'just words' }
      ])
    ).toBe(9)
    expect(
      firstWordAtMs([
        { atMs: 5, text: '  ' },
        { atMs: 9, text: 'just words' }
      ])
    ).toBe(9)
    expect(firstSentenceEndAtMs([{ atMs: 3, text: 'It ends right here.' }])).toBe(3)
  })
})
