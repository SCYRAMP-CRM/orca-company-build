import { describe, expect, it } from 'vitest'
import { distributeHeard } from './api-heard-text'
import { createTextGuard } from './api-text-guard'

function run(deltas: string[]): { text: string; leakedTag: boolean; textAction: boolean } {
  const guard = createTextGuard()
  const text = deltas.map((delta) => guard.push(delta)).join('') + guard.flush()
  return { text, leakedTag: guard.leakedTag, textAction: guard.textAction }
}

function everySplit(text: string): string[][] {
  const out: string[][] = []
  for (let cut = 1; cut < text.length; cut += 1) {
    out.push([text.slice(0, cut), text.slice(cut)])
  }
  return out
}

describe('createTextGuard', () => {
  it('passes plain speech through unchanged', () => {
    expect(run(['The tests ', 'pass. Is ', 'x < 5 ', 'now?'])).toEqual({
      text: 'The tests pass. Is x < 5 now?',
      leakedTag: false,
      textAction: false
    })
  })

  it('drops leaked internal tags with their content, however the deltas are split', () => {
    const raw = '<thinking>plan the reply</thinking>The agent is idle.'
    for (const deltas of everySplit(raw)) {
      expect(run(deltas)).toMatchObject({ text: 'The agent is idle.', leakedTag: true })
    }
  })

  it('removes other tags but keeps the words between them', () => {
    expect(run(['<answer>All ', '214 tests pass.</answer>']).text).toBe('All 214 tests pass.')
  })

  it('stops speaking at an action written out as text, however the deltas are split', () => {
    const raw = "I'll ask it now. send_to_agent(text='run tests')"
    for (const deltas of everySplit(raw)) {
      const result = run(deltas)
      expect(result.textAction).toBe(true)
      expect(result.text).not.toMatch(/send|run tests/)
      expect(result.text.startsWith("I'll ask it now.")).toBe(true)
    }
    expect(run(['Sure. {"text": "fix it", "delivery": "queue"}'])).toMatchObject({
      text: 'Sure. ',
      textAction: true
    })
    expect(run(['On it. <function_calls><invoke name="x">'])).toMatchObject({
      text: 'On it. ',
      textAction: true
    })
  })

  it('does not hold ordinary words that merely start like an action name', () => {
    const guard = createTextGuard()
    expect(guard.push('Please read the summary ')).toBe('Please read the summary ')
    expect(guard.push('or send')).toBe('or ')
    expect(guard.push(' it.')).toBe('send it.')
  })
})

describe('distributeHeard', () => {
  it('splits what was heard across the model calls that produced the reply', () => {
    expect(
      distributeHeard("I'll check. The agent replied that all tests", [
        "I'll check.",
        'The agent replied that all tests pass.'
      ])
    ).toEqual(["I'll check.", 'The agent replied that all tests'])
    expect(distributeHeard('I will', ['I will ask it.', 'Done.'])).toEqual(['I will', ''])
    expect(distributeHeard('', ['Anything.'])).toEqual([''])
  })

  it('keeps words the speech sanitiser changed with the part they were heard in', () => {
    expect(distributeHeard('Open the billing file now', ['Open `billing.ts` now'])).toEqual([
      'Open the billing file now'
    ])
  })
})
