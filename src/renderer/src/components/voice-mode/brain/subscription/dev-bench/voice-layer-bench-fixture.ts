// The fixed measurement input of shared brief 3.11: the digest and questions of
// scratch\voice-mode\bench\subscription-bench.mjs lines 19-39, copied verbatim.
const DIGEST_LINE =
  'Turn {n}: the user asked the agent to refactor the billing module; the agent read six files, ran the tests, fixed two failures in invoice rounding and reported that all 214 tests pass.'

export const VOICE_BENCH_DIGEST = Array.from({ length: 40 }, (_, index) =>
  DIGEST_LINE.replace('{n}', String(index + 1))
).join('\n')

export const VOICE_BENCH_QUESTIONS = [
  'What is the agent working on right now?',
  'Did the tests pass?',
  'How many tests are there?',
  'Which module was refactored?',
  'What was fixed?',
  'Is anything waiting on me?',
  'Give me a one sentence summary.'
] as const

/**
 * Index of the mark ending the first sentence of a raw reply (shared brief 3.11): the first `.`, `?`
 * or `!` at character 12 or later that is followed by whitespace, or by the end of the reply once
 * `ended`. Null while not known yet.
 */
export function firstSentenceEndIndex(text: string, ended: boolean): number | null {
  for (let index = 11; index < text.length; index += 1) {
    const char = text[index]
    if (char !== '.' && char !== '?' && char !== '!') {
      continue
    }
    const next = text[index + 1]
    if (next === undefined) {
      return ended ? index : null
    }
    if (/\s/.test(next)) {
      return index
    }
  }
  return ended && text.length > 0 ? text.length - 1 : null
}
