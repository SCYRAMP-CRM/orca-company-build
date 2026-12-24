import { describe, expect, it } from 'vitest'
import { parseVoiceAction, VOICE_ACTION_SPECS } from '../voice-action-catalog'

const ACTION_TYPES = [
  'send_to_agent',
  'interrupt_agent',
  'answer_approval',
  'answer_question',
  'read_chat',
  'end_voice'
]

function objectSchemas(schema: unknown): Record<string, unknown>[] {
  if (typeof schema !== 'object' || schema === null) {
    return []
  }
  const node = Object.fromEntries(Object.entries(schema))
  const own = node.type === 'object' ? [node] : []
  return [...own, ...Object.values(node).flatMap((child) => objectSchemas(child))]
}

describe('VOICE_ACTION_SPECS', () => {
  it('has exactly one entry per action type, each a closed schema with required fields', () => {
    expect(VOICE_ACTION_SPECS.map((spec) => spec.name).sort()).toEqual([...ACTION_TYPES].sort())
    for (const spec of VOICE_ACTION_SPECS) {
      const objects = objectSchemas(spec.inputSchema)
      expect(objects.length).toBeGreaterThan(0)
      for (const object of objects) {
        expect(object.additionalProperties).toBe(false)
        expect(Array.isArray(object.required)).toBe(true)
      }
      expect(`${spec.description} ${JSON.stringify(spec.inputSchema)}`).not.toMatch(/\btools?\b/i)
    }
  })

  it('lets answer_approval carry only a request id and allow or deny', () => {
    const approval = VOICE_ACTION_SPECS.find((spec) => spec.name === 'answer_approval')
    expect(approval?.inputSchema).toMatchObject({
      properties: { requestId: { type: 'string' }, decision: { enum: ['allow', 'deny'] } },
      required: ['requestId', 'decision']
    })
    expect(Object.keys(Object(approval?.inputSchema.properties))).toEqual(['requestId', 'decision'])
  })

  it('is frozen, so neither brain can change the cached prompt by accident', () => {
    expect(Object.isFrozen(VOICE_ACTION_SPECS)).toBe(true)
    expect(Object.isFrozen(VOICE_ACTION_SPECS[0].inputSchema)).toBe(true)
  })
})

describe('parseVoiceAction', () => {
  it('accepts a valid call of every action type', () => {
    expect(
      parseVoiceAction('send_to_agent', { text: ' Run the tests ', delivery: 'steer' })
    ).toEqual({
      ok: true,
      action: { type: 'send_to_agent', text: 'Run the tests', delivery: 'steer' }
    })
    expect(parseVoiceAction('interrupt_agent', {})).toEqual({
      ok: true,
      action: { type: 'interrupt_agent' }
    })
    expect(parseVoiceAction('end_voice', undefined)).toEqual({
      ok: true,
      action: { type: 'end_voice' }
    })
    expect(parseVoiceAction('answer_approval', { requestId: 'r1', decision: 'deny' })).toEqual({
      ok: true,
      action: { type: 'answer_approval', requestId: 'r1', decision: 'deny' }
    })
    expect(
      parseVoiceAction('answer_question', {
        requestId: 'r2',
        answers: [
          { questionId: 'q1', optionIds: ['o2'] },
          { questionId: 'q2', optionIds: [], other: ' blue ' }
        ]
      })
    ).toEqual({
      ok: true,
      action: {
        type: 'answer_question',
        requestId: 'r2',
        answers: [
          { questionId: 'q1', optionIds: ['o2'] },
          { questionId: 'q2', optionIds: [], other: 'blue' }
        ]
      }
    })
    expect(parseVoiceAction('read_chat', { what: 'search', query: 'invoice' })).toEqual({
      ok: true,
      action: { type: 'read_chat', what: 'search', query: 'invoice' }
    })
    expect(parseVoiceAction('read_chat', { what: 'outline', query: 'ignored' })).toEqual({
      ok: true,
      action: { type: 'read_chat', what: 'outline' }
    })
  })

  it('refuses an approval that names an option or any decision other than allow or deny', () => {
    for (const input of [
      { requestId: 'r1', decision: 'allow_always' },
      { requestId: 'r1', decision: 'allow', optionId: 'allow_session' },
      { requestId: '', decision: 'allow' },
      { decision: 'allow' }
    ]) {
      expect(parseVoiceAction('answer_approval', input).ok).toBe(false)
    }
  })

  it('refuses unknown actions, unknown fields and malformed values', () => {
    const cases: [string, unknown][] = [
      ['approve_everything', {}],
      ['send_to_agent', { text: '', delivery: 'queue' }],
      ['send_to_agent', { text: 'x', delivery: 'now' }],
      ['send_to_agent', { text: 'x', delivery: 'queue', priority: 1 }],
      ['send_to_agent', 'run the tests'],
      ['send_to_agent', ['x']],
      ['interrupt_agent', { force: true }],
      ['answer_question', { requestId: 'r', answers: [] }],
      ['answer_question', { requestId: 'r', answers: [{ questionId: 'q', optionIds: [] }] }],
      ['answer_question', { requestId: 'r', answers: [{ questionId: 'q', optionIds: [7] }] }],
      ['answer_question', { requestId: 'r', answers: ['q'] }],
      ['read_chat', { what: 'search' }],
      ['read_chat', { what: 'files' }]
    ]
    for (const [name, input] of cases) {
      const parsed = parseVoiceAction(name, input)
      expect(parsed.ok, `${name} ${JSON.stringify(input)}`).toBe(false)
    }
  })

  it('never throws, whatever the model produced', () => {
    const hostile = Object.defineProperty({}, 'text', {
      enumerable: true,
      get() {
        throw new Error('boom')
      }
    })
    const proxy = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('boom')
        }
      }
    )
    for (const input of [hostile, proxy, 42, 'x', null, Symbol('s'), () => 1, new Map()]) {
      expect(() => parseVoiceAction('send_to_agent', input)).not.toThrow()
      expect(parseVoiceAction('send_to_agent', input).ok).toBe(false)
    }
  })
})
