import { describe, expect, it } from 'vitest'
import { createScriptedVoiceBrain } from './scripted-voice-brain'

const deps = (signal: AbortSignal) => ({
  context: async () => {
    throw new Error('unused')
  },
  act: async () => {
    throw new Error('unused')
  },
  signal
})

async function collect(iterable: AsyncIterable<{ type: string; delta?: string }>): Promise<string> {
  let text = ''
  for await (const event of iterable) {
    if (event.type === 'text') {
      text += event.delta
    }
  }
  return text
}

describe('scripted test brain', () => {
  const script = {
    replies: [
      {
        match: 'giraffe',
        text: 'One, two, three, four.',
        firstTextMs: 1,
        chunkChars: 5,
        chunkMs: 1
      }
    ],
    fallback: { text: 'Okay.', firstTextMs: 1 }
  }
  it('replies with the matching scripted text, in chunks, and never acts', async () => {
    const brain = createScriptedVoiceBrain('subscription-claude', script)
    const reply = await collect(
      brain.turn({ kind: 'user', text: 'purple giraffe' }, deps(new AbortController().signal))
    )
    expect(reply).toBe('One, two, three, four.')
    expect(
      await collect(brain.turn({ kind: 'user', text: 'stop' }, deps(new AbortController().signal)))
    ).toBe('Okay.')
  })
  it('ends quietly when aborted', async () => {
    const brain = createScriptedVoiceBrain('subscription-claude', script)
    const abort = new AbortController()
    abort.abort()
    expect(await collect(brain.turn({ kind: 'user', text: 'giraffe' }, deps(abort.signal)))).toBe(
      ''
    )
  })
})
