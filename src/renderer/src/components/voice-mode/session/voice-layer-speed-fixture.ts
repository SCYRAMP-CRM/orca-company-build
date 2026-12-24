// The one fixed input every speed measurement uses (shared brief 3.11): the digest and questions of
// scratch\voice-mode\bench\subscription-bench.mjs lines 19-39. Every layer and both bench scripts
// use the same ones.

const DIGEST_LINE =
  'Turn {n}: the user asked the agent to refactor the billing module; the agent read six files, ran the tests, fixed two failures in invoice rounding and reported that all 214 tests pass.'

export const VOICE_SPEED_DIGEST = Array.from({ length: 40 }, (_, index) =>
  DIGEST_LINE.replace('{n}', String(index + 1))
).join('\n')

export const VOICE_SPEED_QUESTIONS: readonly string[] = [
  'What is the agent working on right now?',
  'Did the tests pass?',
  'How many tests are there?',
  'Which module was refactored?',
  'What was fixed?',
  'Is anything waiting on me?',
  'Give me a one sentence summary.'
]

/** One cold turn, then this many warm ones. */
export const VOICE_SPEED_WARM_TURNS = 3
